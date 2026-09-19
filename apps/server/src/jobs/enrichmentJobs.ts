import crypto from "node:crypto";
import type { EnrichmentJob, PlaylistSummary, PlaylistTrack } from "@yeetster/shared";
import type { SongCache } from "../cache/songCache.js";
import {
  classifyClaudeError,
  describeError,
  enrichBatch,
  estimateUsd,
  fallbackRecord,
  needsVerification,
  toSongRecord,
  verifyTrack,
  type CallUsage,
} from "../claude/enricher.js";
import type { TrackEnrichment } from "../claude/schema.js";
import { config } from "../config.js";
import { sleep } from "../lib/errors.js";

const JOB_RETENTION_MS = 10 * 60_000;
const RATE_LIMIT_PAUSE_MS = 30_000;

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

function addUsage(job: EnrichmentJob, model: string, usage: CallUsage): void {
  job.usage.inputTokens += usage.inputTokens;
  job.usage.outputTokens += usage.outputTokens;
  job.usage.webSearches += usage.webSearches;
  job.usage.estimatedUsd += estimateUsd(model, usage);
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export class EnrichmentJobs {
  private readonly jobs = new Map<string, EnrichmentJob>();
  private readonly runningByPlaylist = new Map<string, string>();

  constructor(private readonly cache: SongCache) {}

  get(jobId: string): EnrichmentJob | undefined {
    return this.jobs.get(jobId);
  }

  runningJobFor(playlistId: string): EnrichmentJob | undefined {
    const id = this.runningByPlaylist.get(playlistId);
    return id ? this.jobs.get(id) : undefined;
  }

  /**
   * Starts (or returns the already running) enrichment job for a playlist.
   * `force` lists track IDs that must be re-enriched even though they are cached.
   */
  start(playlist: PlaylistSummary, force: string[] = []): EnrichmentJob {
    const existing = this.runningJobFor(playlist.id);
    if (existing) return existing;

    const forceSet = new Set(force);
    const todo = playlist.playable.filter((t) => forceSet.has(t.trackId) || !this.cache.has(t.trackId));
    const job: EnrichmentJob = {
      id: crypto.randomUUID(),
      playlistId: playlist.id,
      status: "running",
      total: playlist.playable.length,
      cached: playlist.playable.length - todo.length,
      pass1Done: 0,
      pass2Total: 0,
      pass2Done: 0,
      failed: 0,
      usage: { inputTokens: 0, outputTokens: 0, webSearches: 0, estimatedUsd: 0 },
      models: { pass1: config.CLAUDE_MODEL_PASS1, pass2: config.CLAUDE_MODEL_PASS2 },
    };
    this.jobs.set(job.id, job);
    this.runningByPlaylist.set(playlist.id, job.id);

    void this.run(job, todo)
      .catch((err) => {
        job.status = "failed";
        job.error = describeError(err);
      })
      .finally(() => {
        if (job.status === "running") job.status = "done";
        this.runningByPlaylist.delete(playlist.id);
        this.cache.flush();
        setTimeout(() => this.jobs.delete(job.id), JOB_RETENTION_MS).unref();
      });

    return job;
  }

  private async run(job: EnrichmentJob, todo: PlaylistTrack[]): Promise<void> {
    const toVerify: PlaylistTrack[] = [];
    let fatal: string | null = null;

    await runPool(chunk(todo, config.ENRICH_BATCH_SIZE), config.ENRICH_PASS1_CONCURRENCY, async (batch) => {
      if (fatal) return;
      const results = await this.pass1Batch(batch, job);
      if (results === "auth") {
        fatal = "Claude rejected the API key (ANTHROPIC_API_KEY). Fix .env and restart the server.";
        return;
      }
      for (const track of batch) {
        const result = results.get(track.trackId);
        if (!result) {
          this.cache.upsertFromEnrichment(fallbackRecord(track, "no result from Claude"));
          job.failed += 1;
        } else {
          // Write the provisional pass-1 answer first so an interrupted pass 2 still leaves data behind.
          this.cache.upsertFromEnrichment(toSongRecord(track, result, "claude"));
          if (needsVerification(result)) toVerify.push(track);
        }
        job.pass1Done += 1;
      }
    });

    if (fatal) {
      job.status = "failed";
      job.error = fatal;
      return;
    }

    job.pass2Total = toVerify.length;
    await runPool(toVerify, config.ENRICH_PASS2_CONCURRENCY, async (track) => {
      try {
        const { result, usage } = await verifyTrack(track);
        addUsage(job, config.CLAUDE_MODEL_PASS2, usage);
        this.cache.upsertFromEnrichment(toSongRecord(track, result, "claude_web"));
      } catch (err) {
        // Keep the provisional pass-1 record; it is already flagged low confidence.
        console.warn(`pass 2 failed for ${track.trackId} (${track.title}): ${describeError(err)}`);
      } finally {
        job.pass2Done += 1;
      }
    });
  }

  /** Runs one pass-1 batch, retrying missing tracks individually. Returns "auth" on an unrecoverable key error. */
  private async pass1Batch(batch: PlaylistTrack[], job: EnrichmentJob): Promise<Map<string, TrackEnrichment> | "auth"> {
    const results = new Map<string, TrackEnrichment>();
    const wanted = new Set(batch.map((t) => t.trackId));

    const attempt = async (tracks: PlaylistTrack[]): Promise<"ok" | "auth" | "failed"> => {
      let rateLimitedOnce = false;
      for (;;) {
        try {
          const { results: batchResults, usage } = await enrichBatch(tracks);
          addUsage(job, config.CLAUDE_MODEL_PASS1, usage);
          for (const r of batchResults) {
            if (wanted.has(r.track_id) && !results.has(r.track_id)) results.set(r.track_id, r);
          }
          return "ok";
        } catch (err) {
          const kind = classifyClaudeError(err);
          if (kind === "auth") return "auth";
          if (kind === "rate_limit" && !rateLimitedOnce) {
            rateLimitedOnce = true;
            await sleep(RATE_LIMIT_PAUSE_MS);
            continue;
          }
          console.warn(`pass 1 batch of ${tracks.length} failed: ${describeError(err)}`);
          return "failed";
        }
      }
    };

    const first = await attempt(batch);
    if (first === "auth") return "auth";
    if (first === "failed") {
      // Leave results empty; the caller records fallbacks for every track in the batch.
      return results;
    }

    const missing = batch.filter((t) => !results.has(t.trackId));
    for (const track of missing) {
      const single = await attempt([track]);
      if (single === "auth") return "auth";
    }
    return results;
  }
}
