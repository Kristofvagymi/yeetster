import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { PlaylistTrack, SongRecord, YearSource } from "@yeetster/shared";
import { config } from "../config.js";
import { PASS1_SYSTEM, PASS2_SYSTEM } from "./prompts.js";
import { BatchEnrichment, TrackEnrichment, type PromptTrack } from "./schema.js";

const MODEL = "claude-opus-5";
const MIN_TAIL_MS = 20_000; // never start so late that fewer than 20 s remain
const MIN_YEAR = 1900;

let client: Anthropic | null = null;
function getClient(): Anthropic {
  client ??= new Anthropic({ apiKey: config.ANTHROPIC_API_KEY, maxRetries: 3 });
  return client;
}

export function toPromptShape(tracks: PlaylistTrack[]): PromptTrack[] {
  return tracks.map((t) => ({
    track_id: t.trackId,
    title: t.title,
    artists: t.artists,
    album: t.album,
    album_type: t.albumType,
    spotify_release_date: t.spotifyReleaseDate,
    duration_ms: t.durationMs,
  }));
}

/** Pass 1: knowledge only, one call for a whole batch. */
export async function enrichBatch(tracks: PlaylistTrack[]): Promise<TrackEnrichment[]> {
  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 16000,
    system: PASS1_SYSTEM,
    output_config: { effort: "medium", format: zodOutputFormat(BatchEnrichment) },
    messages: [{ role: "user", content: JSON.stringify({ tracks: toPromptShape(tracks) }) }],
  });
  if (!response.parsed_output) {
    throw new Error(`Unparseable enrichment response (stop_reason=${response.stop_reason})`);
  }
  return response.parsed_output.results;
}

/** Pass 2: one track, verified with web search. */
export async function verifyTrack(track: PlaylistTrack): Promise<TrackEnrichment> {
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: JSON.stringify({ track: toPromptShape([track])[0] }) },
  ];
  // The server-side search loop can pause after its iteration cap; resume by echoing the turn back.
  for (let resumes = 0; resumes < 3; resumes++) {
    const response = await getClient().messages.parse({
      model: MODEL,
      max_tokens: 16000,
      system: PASS2_SYSTEM,
      tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }],
      output_config: { effort: "high", format: zodOutputFormat(TrackEnrichment) },
      messages,
    });
    if (response.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: response.content });
      continue;
    }
    if (!response.parsed_output) {
      throw new Error(`Unparseable verification response (stop_reason=${response.stop_reason})`);
    }
    return response.parsed_output;
  }
  throw new Error("Verification did not finish after repeated pause_turn responses");
}

export function heuristicStartMs(durationMs: number): number {
  return clampStart(Math.min(45_000, Math.round(durationMs * 0.35)), durationMs);
}

export function clampStart(startMs: number, durationMs: number): number {
  const max = Math.max(0, durationMs - MIN_TAIL_MS);
  return Math.min(Math.max(0, Math.floor(startMs)), max);
}

export function isPlausibleYear(year: number | null): year is number {
  return year !== null && Number.isInteger(year) && year >= MIN_YEAR && year <= new Date().getFullYear();
}

/** Turns a raw model result into a cache row, applying clamps and fallbacks. */
export function toSongRecord(track: PlaylistTrack, result: TrackEnrichment, source: YearSource): SongRecord {
  const verifiedYear = isPlausibleYear(result.year) ? result.year : null;
  const startFromModel =
    result.start_ms !== null && result.start_confidence !== "low" ? clampStart(result.start_ms, track.durationMs) : null;

  return {
    trackId: track.trackId,
    title: track.title,
    artists: track.artists,
    album: track.album,
    durationMs: track.durationMs,
    spotifyReleaseDate: track.spotifyReleaseDate,
    year: verifiedYear ?? track.spotifyReleaseYear,
    yearConfidence: verifiedYear !== null ? result.year_confidence : "low",
    yearSource: verifiedYear !== null ? source : "spotify_fallback",
    startMs: startFromModel ?? heuristicStartMs(track.durationMs),
    startSource: startFromModel !== null ? "claude" : "heuristic",
    notes: result.notes.slice(0, 200),
    updatedAt: new Date().toISOString(),
  };
}

export function fallbackRecord(track: PlaylistTrack, reason: string): SongRecord {
  return {
    trackId: track.trackId,
    title: track.title,
    artists: track.artists,
    album: track.album,
    durationMs: track.durationMs,
    spotifyReleaseDate: track.spotifyReleaseDate,
    year: track.spotifyReleaseYear,
    yearConfidence: "low",
    yearSource: "spotify_fallback",
    startMs: heuristicStartMs(track.durationMs),
    startSource: "heuristic",
    notes: `Unverified: ${reason}`.slice(0, 200),
    updatedAt: new Date().toISOString(),
  };
}

/** Whether a pass-1 result should be sent through the web-search verification pass. */
export function needsVerification(result: TrackEnrichment): boolean {
  return result.year === null || result.year_confidence === "low" || !isPlausibleYear(result.year);
}

export type ClaudeFailure = "auth" | "rate_limit" | "other";

export function classifyClaudeError(err: unknown): ClaudeFailure {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return "auth";
  if (err instanceof Anthropic.RateLimitError) return "rate_limit";
  return "other";
}

export function describeError(err: unknown): string {
  if (err instanceof Anthropic.APIError) return `${err.name} ${err.status ?? ""}: ${err.message}`.trim();
  if (err instanceof Error) return err.message;
  return String(err);
}
