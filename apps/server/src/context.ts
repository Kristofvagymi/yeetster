import path from "node:path";
import type { PlaylistSummary } from "@yeetster/shared";
import { SongCache } from "./cache/songCache.js";
import { config } from "./config.js";
import { EnrichmentJobs } from "./jobs/enrichmentJobs.js";

export interface AppContext {
  cache: SongCache;
  jobs: EnrichmentJobs;
  /** Playlists loaded in this server session, so /songs and /enrich do not re-fetch from Spotify. */
  playlists: Map<string, PlaylistSummary>;
}

export function createContext(): AppContext {
  const cache = new SongCache(path.join(config.DATA_DIR, "songs.csv"));
  cache.load();
  return {
    cache,
    jobs: new EnrichmentJobs(cache),
    playlists: new Map(),
  };
}
