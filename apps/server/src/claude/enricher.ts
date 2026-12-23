import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { PlaylistTrack, SongRecord, YearSource } from "@yeetster/shared";
import { config } from "../config.js";
import { PASS1_SYSTEM, PASS2_SYSTEM } from "./prompts.js";
import { BatchEnrichment, TrackEnrichment, type PromptTrack } from "./schema.js";

const MIN_TAIL_MS = 20_000; // never start so late that fewer than 20 s remain
const MIN_YEAR = 1900;

/** Token usage of one call, normalised so the job can add it up. */
export interface CallUsage {
  /** Whole prompt: uncached tokens + cache reads + cache writes. */
  inputTokens: number;
  outputTokens: number;
  /** Part of inputTokens served from the prompt cache (billed at 10%). */
  cacheReadInputTokens: number;
  /** Part of inputTokens written to the prompt cache (billed at 125%). */
  cacheCreationInputTokens: number;
  webSearches: number;
}

export function emptyUsage(): CallUsage {
  return { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, webSearches: 0 };
}

export function addUsage(into: CallUsage, add: CallUsage): void {
  into.inputTokens += add.inputTokens;
  into.outputTokens += add.outputTokens;
  into.cacheReadInputTokens += add.cacheReadInputTokens;
  into.cacheCreationInputTokens += add.cacheCreationInputTokens;
  into.webSearches += add.webSearches;
}

export function usageOf(response: { usage: Anthropic.Usage }): CallUsage {
  const u = response.usage;
  const cacheRead = u.cache_read_input_tokens ?? 0;
  const cacheCreation = u.cache_creation_input_tokens ?? 0;
  return {
    inputTokens: u.input_tokens + cacheRead + cacheCreation,
    outputTokens: u.output_tokens,
    cacheReadInputTokens: cacheRead,
    cacheCreationInputTokens: cacheCreation,
    webSearches: u.server_tool_use?.web_search_requests ?? 0,
  };
}

// List prices per million tokens, used only for the on-screen estimate. Unknown models fall back to Sonnet pricing.
const PRICE_PER_MTOK: Record<string, { input: number; output: number }> = {
  "claude-opus-5": { input: 5, output: 25 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-haiku-4-5": { input: 1, output: 5 },
};
const WEB_SEARCH_USD_PER_SEARCH = 0.01;
// Prompt-cache reads cost 10% of the input price; 5-minute cache writes cost 125%.
const CACHE_READ_PRICE_FACTOR = 0.1;
const CACHE_WRITE_PRICE_FACTOR = 1.25;

export function estimateUsd(model: string, usage: CallUsage): number {
  const price = PRICE_PER_MTOK[model] ?? PRICE_PER_MTOK["claude-sonnet-5"];
  const uncachedInput = usage.inputTokens - usage.cacheReadInputTokens - usage.cacheCreationInputTokens;
  const billableInput =
    uncachedInput +
    usage.cacheReadInputTokens * CACHE_READ_PRICE_FACTOR +
    usage.cacheCreationInputTokens * CACHE_WRITE_PRICE_FACTOR;
  return (
    (billableInput / 1_000_000) * price.input +
    (usage.outputTokens / 1_000_000) * price.output +
    usage.webSearches * WEB_SEARCH_USD_PER_SEARCH
  );
}

let client: Anthropic | null = null;
function getClient(): Anthropic {
  client ??= new Anthropic({ apiKey: config.ANTHROPIC_API_KEY, maxRetries: 3 });
  return client;
}

// A breakpoint on the system prompt caches tools + system for every call of a pass. It matters most in pass 2:
// once a request carries any cache_control marker, the API also caches each web-search result before the next
// iteration of its server-side search loop (and across pause_turn resumes), so the search results - the bulk of
// pass-2 input - are read from cache instead of being re-processed. Calls within a job are seconds apart, so the
// default 5-minute TTL is enough; the 1-hour TTL would only double the write price.
function cachedSystem(text: string): Anthropic.TextBlockParam[] {
  return [{ type: "text", text, cache_control: { type: "ephemeral" } }];
}
const PASS1_SYSTEM_BLOCKS = cachedSystem(PASS1_SYSTEM);
const PASS2_SYSTEM_BLOCKS = cachedSystem(PASS2_SYSTEM);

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
export async function enrichBatch(tracks: PlaylistTrack[]): Promise<{ results: TrackEnrichment[]; usage: CallUsage }> {
  const response = await getClient().messages.parse({
    model: config.CLAUDE_MODEL_PASS1,
    max_tokens: 16000,
    system: PASS1_SYSTEM_BLOCKS,
    output_config: { effort: config.CLAUDE_EFFORT_PASS1, format: zodOutputFormat(BatchEnrichment) },
    messages: [{ role: "user", content: JSON.stringify({ tracks: toPromptShape(tracks) }) }],
  });
  if (!response.parsed_output) {
    throw new Error(`Unparseable enrichment response (stop_reason=${response.stop_reason})`);
  }
  return { results: response.parsed_output.results, usage: usageOf(response) };
}

/** Pass 2: one track, verified with web search. */
export async function verifyTrack(track: PlaylistTrack): Promise<{ result: TrackEnrichment; usage: CallUsage }> {
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: JSON.stringify({ track: toPromptShape([track])[0] }) },
  ];
  const usage = emptyUsage();
  // The server-side search loop can pause after its iteration cap; resume by echoing the turn back.
  for (let resumes = 0; resumes < 3; resumes++) {
    const response = await getClient().messages.parse({
      model: config.CLAUDE_MODEL_PASS2,
      max_tokens: 16000,
      system: PASS2_SYSTEM_BLOCKS,
      tools: [{ type: "web_search_20260209", name: "web_search", max_uses: config.WEB_SEARCH_MAX_USES }],
      output_config: { effort: config.CLAUDE_EFFORT_PASS2, format: zodOutputFormat(TrackEnrichment) },
      messages,
    });
    addUsage(usage, usageOf(response));
    if (response.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: response.content });
      continue;
    }
    if (!response.parsed_output) {
      throw new Error(`Unparseable verification response (stop_reason=${response.stop_reason})`);
    }
    return { result: response.parsed_output, usage };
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
    ...(track.coverUrl ? { coverUrl: track.coverUrl } : {}),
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
    ...(track.coverUrl ? { coverUrl: track.coverUrl } : {}),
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
