import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SongRecord } from "@yeetster/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SongCache, parseRecords, serializeRecords } from "./songCache.js";

function record(overrides: Partial<SongRecord> = {}): SongRecord {
  return {
    trackId: "4u7EnebtmKWzUH433cf5Qv",
    title: 'Bohemian Rhapsody - Remastered 2011, "Deluxe"',
    artists: ["Queen", "Some; Body"],
    album: "A Night At The Opera, Deluxe",
    durationMs: 354_320,
    spotifyReleaseDate: "1975-11-21",
    year: 1975,
    yearConfidence: "high",
    yearSource: "claude",
    startMs: 52_000,
    startSource: "claude",
    notes: "remaster of the 1975 single, line\nbreak",
    updatedAt: "2026-09-19T10:00:00.000Z",
    ...overrides,
  };
}

describe("CSV round trip", () => {
  it("preserves commas, quotes and newlines in fields", () => {
    const csv = serializeRecords([record()]);
    const [parsed] = parseRecords(csv);
    // "; " is the artist separator, so an artist containing it splits - acceptable and documented.
    expect(parsed).toEqual({ ...record(), artists: ["Queen", "Some", "Body"] });
  });

  it("skips invalid rows instead of failing", () => {
    const bad: string[] = [];
    const csv = serializeRecords([record()]) + "zzz,Title,,,,,not-a-year,high,claude,0,claude,,\n";
    const parsed = parseRecords(csv, (line, err) => bad.push(`${line}:${err}`));
    expect(parsed).toHaveLength(1);
    expect(bad).toEqual(["3:invalid year \"not-a-year\""]);
  });

  it("keeps the cover URL, and leaves it out when the column is empty", () => {
    const cover = "https://i.scdn.co/image/abc";
    expect(parseRecords(serializeRecords([record({ coverUrl: cover })]))[0].coverUrl).toBe(cover);
    expect(parseRecords(serializeRecords([record()]))[0]).not.toHaveProperty("coverUrl");
  });

  it("reads a file written before the cover_url column existed", () => {
    const csv =
      "track_id,title,artists,album,duration_ms,spotify_release_date,year,year_confidence,year_source,start_ms,start_source,notes,updated_at\n" +
      "t1,Song,A,Album,200000,1999,1999,high,claude,45000,heuristic,,2026-09-19T10:00:00.000Z\n";
    const [parsed] = parseRecords(csv);
    expect(parsed.year).toBe(1999);
    expect(parsed).not.toHaveProperty("coverUrl");
  });

  it("returns nothing for an empty file", () => {
    expect(parseRecords("")).toEqual([]);
    expect(parseRecords("\n")).toEqual([]);
  });
});

describe("SongCache", () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "yeetster-cache-"));
    file = path.join(dir, "songs.csv");
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("loads what it flushed", () => {
    const cache = new SongCache(file, 0);
    cache.load();
    cache.upsertFromEnrichment(record());
    cache.flush();

    const again = new SongCache(file, 0);
    again.load();
    expect(again.size).toBe(1);
    expect(again.get(record().trackId)?.year).toBe(1975);
  });

  it("never lets enrichment overwrite a manual year or start", () => {
    const cache = new SongCache(file, 0);
    cache.upsertFromEnrichment(record());
    cache.override(record().trackId, { year: 1976 });
    const merged = cache.upsertFromEnrichment(record({ year: 1970, yearSource: "claude_web", startMs: 10_000 }));
    expect(merged.year).toBe(1976);
    expect(merged.yearSource).toBe("manual");
    expect(merged.yearConfidence).toBe("high");
    expect(merged.startMs).toBe(10_000); // start was not manual, so it is refreshed

    cache.override(record().trackId, { startMs: 30_000 });
    const merged2 = cache.upsertFromEnrichment(record({ startMs: 5_000 }));
    expect(merged2.startMs).toBe(30_000);
    expect(merged2.startSource).toBe("manual");
  });

  it("keeps a known cover when enrichment brings none, and takes a new one when it does", () => {
    const cache = new SongCache(file, 0);
    cache.upsertFromEnrichment(record({ coverUrl: "old" }));
    expect(cache.upsertFromEnrichment(record({ year: 1976 })).coverUrl).toBe("old");
    expect(cache.upsertFromEnrichment(record({ coverUrl: "new" })).coverUrl).toBe("new");
  });

  it("backfills covers of cached songs only, without touching updated_at", () => {
    const cache = new SongCache(file, 0);
    cache.upsertFromEnrichment(record());
    const changed = cache.backfillCovers([
      { trackId: record().trackId, coverUrl: "cover" },
      { trackId: "not-cached", coverUrl: "other" },
      { trackId: record().trackId }, // no cover from Spotify: nothing to learn
    ]);
    expect(changed).toBe(1);
    expect(cache.has("not-cached")).toBe(false);
    expect(cache.get(record().trackId)).toEqual({ ...record(), coverUrl: "cover" });
    expect(cache.backfillCovers([{ trackId: record().trackId, coverUrl: "cover" }])).toBe(0);

    cache.flush();
    const again = new SongCache(file, 0);
    again.load();
    expect(again.get(record().trackId)?.coverUrl).toBe("cover");
  });

  it("override returns undefined for unknown songs", () => {
    const cache = new SongCache(file, 0);
    expect(cache.override("nope", { year: 2000 })).toBeUndefined();
  });
});
