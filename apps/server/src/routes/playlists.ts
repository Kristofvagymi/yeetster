import { Router } from "express";
import { z } from "zod";
import type { PlaylistSummary, PlaylistTrack, Song, SongRecord } from "@yeetster/shared";
import { fallbackRecord } from "../claude/enricher.js";
import type { AppContext } from "../context.js";
import { ApiError } from "../lib/errors.js";
import { fetchPlaylist, parsePlaylistInput } from "../spotify/playlists.js";

export function joinSong(track: PlaylistTrack, record: SongRecord | undefined): Song {
  const r = record ?? fallbackRecord(track, "not enriched yet");
  return {
    ...track,
    year: r.year,
    yearSource: r.yearSource,
    yearConfidence: r.yearConfidence,
    startMs: r.startMs,
    startSource: r.startSource,
    notes: r.notes,
  };
}

const EnrichBody = z.object({ force: z.array(z.string()).optional() }).optional();

export function playlistsRouter(ctx: AppContext): Router {
  const router = Router();

  /** Fetches from Spotify, keeps the copy for /songs and /enrich, and refreshes library covers. */
  async function fetchAndRemember(id: string): Promise<PlaylistSummary> {
    const summary = await fetchPlaylist(id);
    ctx.playlists.set(id, summary);
    ctx.cache.backfillCovers(summary.playable);
    return summary;
  }

  async function loadPlaylist(id: string): Promise<PlaylistSummary> {
    return ctx.playlists.get(id) ?? fetchAndRemember(id);
  }

  router.get("/resolve", (req, res) => {
    const input = typeof req.query.input === "string" ? req.query.input : "";
    const playlistId = parsePlaylistInput(input);
    if (!playlistId) {
      throw new ApiError(400, "INVALID_INPUT", "That does not look like a Spotify playlist link, URI or ID.");
    }
    res.json({ playlistId });
  });

  router.get("/:id", async (req, res) => {
    const id = String(req.params.id);
    if (!parsePlaylistInput(id)) throw new ApiError(400, "INVALID_INPUT", "Invalid playlist ID.");
    // Always refresh from Spotify when the user explicitly loads a playlist; the in-memory copy
    // exists for the follow-up /songs and /enrich calls.
    res.json(await fetchAndRemember(id));
  });

  router.post("/:id/enrich", async (req, res) => {
    const summary = await loadPlaylist(String(req.params.id));
    const body = EnrichBody.parse(req.body);
    const job = ctx.jobs.start(summary, body?.force ?? []);
    res.status(202).json({ jobId: job.id, job });
  });

  router.get("/:id/songs", async (req, res) => {
    const summary = await loadPlaylist(String(req.params.id));
    const running = ctx.jobs.runningJobFor(summary.id);
    if (running) {
      throw new ApiError(409, "ENRICHMENT_RUNNING", "Songs are still being prepared.", { jobId: running.id });
    }
    const songs: Song[] = summary.playable.map((t) => joinSong(t, ctx.cache.get(t.trackId)));
    res.json(songs);
  });

  return router;
}
