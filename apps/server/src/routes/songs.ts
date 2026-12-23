import { Router } from "express";
import { z } from "zod";
import type { LibraryDeck, PlaylistSummary, PlaylistTrack, SongRecord } from "@yeetster/shared";
import type { AppContext } from "../context.js";
import { ApiError } from "../lib/errors.js";
import { joinSong } from "./playlists.js";

const LIBRARY_PLAYLIST_ID = "library";

const OverrideBody = z
  .object({
    year: z.number().int().min(1900).max(new Date().getFullYear()).optional(),
    startMs: z.number().int().min(0).optional(),
  })
  .refine((b) => b.year !== undefined || b.startMs !== undefined, { message: "Nothing to update." });

const ReenrichBody = z.object({ trackIds: z.array(z.string().min(1)).min(1).max(500) });

/**
 * A cached row carries enough Spotify facts to be re-sent to Claude or played without a playlist.
 * Only `albumType` is unknown; it is a hint for Claude, so "album" is a harmless default.
 */
export function recordToTrack(r: SongRecord): PlaylistTrack {
  return {
    trackId: r.trackId,
    uri: `spotify:track:${r.trackId}`,
    title: r.title,
    artists: r.artists,
    album: r.album,
    albumType: "album",
    spotifyReleaseDate: r.spotifyReleaseDate,
    spotifyReleaseYear: Number.parseInt(r.spotifyReleaseDate.slice(0, 4), 10) || r.year,
    durationMs: r.durationMs,
    ...(r.coverUrl ? { coverUrl: r.coverUrl } : {}),
  };
}

/** Yeetbox: every library song with a verified year; unverified (`spotify_fallback`) ones are only counted. */
export function buildLibraryDeck(records: Iterable<SongRecord>): LibraryDeck {
  const deck: LibraryDeck = { songs: [], unverified: 0 };
  for (const r of records) {
    if (r.yearSource === "spotify_fallback") deck.unverified += 1;
    else deck.songs.push(joinSong(recordToTrack(r), r));
  }
  return deck;
}

export function songsRouter(ctx: AppContext): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    const all = ctx.cache.all().sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    res.json(all);
  });

  router.get("/deck", (_req, res) => {
    res.json(buildLibraryDeck(ctx.cache.all()));
  });

  router.patch("/:trackId", (req, res) => {
    const patch = OverrideBody.parse(req.body);
    const trackId = String(req.params.trackId);
    const existing = ctx.cache.get(trackId);
    if (!existing) throw new ApiError(404, "SONG_NOT_FOUND", `Song ${trackId} is not in the library.`);
    if (patch.startMs !== undefined && existing.durationMs > 0 && patch.startMs >= existing.durationMs) {
      throw new ApiError(400, "INVALID_INPUT", "Start position must be before the end of the track.");
    }
    res.json(ctx.cache.override(trackId, patch));
  });

  router.post("/reenrich", (req, res) => {
    const { trackIds } = ReenrichBody.parse(req.body);
    const records = trackIds.map((id) => ctx.cache.get(id)).filter((r): r is SongRecord => Boolean(r));
    if (records.length === 0) throw new ApiError(404, "SONG_NOT_FOUND", "None of those songs are in the library.");
    const pseudo: PlaylistSummary = {
      id: LIBRARY_PLAYLIST_ID,
      name: "Library re-enrichment",
      owner: "",
      total: records.length,
      playable: records.map(recordToTrack),
      skipped: [],
    };
    const job = ctx.jobs.start(pseudo, trackIds);
    res.status(202).json({ jobId: job.id, job });
  });

  return router;
}
