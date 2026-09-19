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

  it("override returns undefined for unknown songs", () => {
    const cache = new SongCache(file, 0);
    expect(cache.override("nope", { year: 2000 })).toBeUndefined();
  });
});
