// Types shared between the server and the web app.
// Keep this file free of runtime dependencies - it is imported as TypeScript source by both sides.

export type Confidence = "high" | "medium" | "low";
export type YearSource = "claude" | "claude_web" | "manual" | "spotify_fallback";
export type StartSource = "claude" | "heuristic" | "manual";

/** Raw Spotify facts about a playlist track, before any enrichment. */
export interface PlaylistTrack {
  trackId: string;
  uri: string;
  title: string;
  artists: string[];
  album: string;
  albumType: "album" | "single" | "compilation";
  spotifyReleaseDate: string;
  spotifyReleaseYear: number;
  durationMs: number;
  coverUrl?: string;
}

/** One row of the song cache (data/songs.csv). */
export interface SongRecord {
  trackId: string;
  title: string;
  artists: string[];
  album: string;
  durationMs: number;
  spotifyReleaseDate: string;
  year: number;
  yearConfidence: Confidence;
  yearSource: YearSource;
  startMs: number;
  startSource: StartSource;
  notes: string;
  updatedAt: string;
  /** Album cover from the last time this song came through a playlist; lets Yeetbox games show art. */
  coverUrl?: string;
}

/** What the game consumes: a playlist track joined with its cached enrichment. */
export interface Song extends PlaylistTrack {
  year: number;
  yearSource: YearSource;
  yearConfidence: Confidence;
  startMs: number;
  startSource: StartSource;
  notes: string;
}

export interface SkipReason {
  reason: "local_file" | "episode" | "unavailable" | "too_short" | "duplicate";
  count: number;
}

export interface PlaylistSummary {
  id: string;
  name: string;
  owner: string;
  imageUrl?: string;
  total: number;
  playable: PlaylistTrack[];
  skipped: SkipReason[];
}

/** Yeetbox: the whole song library as a deck, without a playlist. */
export interface LibraryDeck {
  /** Every cached song with a verified year (anything but `spotify_fallback`). */
  songs: Song[];
  /** Library songs left out because their year is unverified. */
  unverified: number;
}

export interface EnrichmentUsage {
  /** Whole prompt size; includes the cached parts below. */
  inputTokens: number;
  outputTokens: number;
  /** Part of inputTokens served from the prompt cache (system prompt, web-search results between loop iterations). */
  cacheReadInputTokens: number;
  /** Part of inputTokens written to the prompt cache. */
  cacheCreationInputTokens: number;
  webSearches: number;
  /** Rough USD estimate from list prices of the configured models; informational only. */
  estimatedUsd: number;
}

export interface EnrichmentJob {
  id: string;
  playlistId: string;
  status: "running" | "done" | "failed";
  total: number;
  cached: number;
  pass1Done: number;
  pass2Total: number;
  pass2Done: number;
  failed: number;
  usage: EnrichmentUsage;
  models: { pass1: string; pass2: string };
  error?: string;
}

export interface AuthStatus {
  loggedIn: boolean;
  displayName?: string;
  product?: string;
  isPremium: boolean;
}

export interface AccessTokenResponse {
  accessToken: string;
  expiresAt: number;
}

export interface PlayRequest {
  deviceId: string;
  uri: string;
  positionMs: number;
}

export interface SongOverrideRequest {
  year?: number;
  startMs?: number;
}

export type ApiErrorCode =
  | "NOT_LOGGED_IN"
  | "NOT_PREMIUM"
  | "INVALID_INPUT"
  | "PLAYLIST_NOT_FOUND"
  | "PLAYLIST_NOT_ACCESSIBLE"
  | "PLAYLIST_EMPTY"
  | "SPOTIFY_RATE_LIMITED"
  | "SPOTIFY_ERROR"
  | "ENRICHMENT_RUNNING"
  | "JOB_NOT_FOUND"
  | "SONG_NOT_FOUND"
  | "CLAUDE_CONFIG_ERROR"
  | "PLAYBACK_ERROR"
  | "INTERNAL";

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: unknown;
  };
}
