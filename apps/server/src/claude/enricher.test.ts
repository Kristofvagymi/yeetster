import type { PlaylistTrack } from "@yeetster/shared";
import { describe, expect, it } from "vitest";
import { clampStart, fallbackRecord, heuristicStartMs, needsVerification, toSongRecord } from "./enricher.js";

const track: PlaylistTrack = {
  trackId: "t1",
  uri: "spotify:track:t1",
  title: "Song",
  artists: ["A"],
  album: "Album",
  albumType: "album",
  spotifyReleaseDate: "2011-05-01",
  spotifyReleaseYear: 2011,
  durationMs: 240_000,
};

describe("start position", () => {
  it("clamps into [0, duration - 20s]", () => {
    expect(clampStart(-5, 240_000)).toBe(0);
    expect(clampStart(230_000, 240_000)).toBe(220_000);
    expect(clampStart(60_500.7, 240_000)).toBe(60_500);
  });

  it("heuristic is 35% capped at 45s", () => {
    expect(heuristicStartMs(240_000)).toBe(45_000);
    expect(heuristicStartMs(100_000)).toBe(35_000);
    expect(heuristicStartMs(50_000)).toBe(17_500);
  });
});

describe("toSongRecord", () => {
  it("uses the model year and start when plausible", () => {
    const rec = toSongRecord(
      track,
      { track_id: "t1", year: 1975, year_confidence: "high", start_ms: 52_000, start_confidence: "medium", notes: "ok" },
      "claude",
    );
    expect(rec).toMatchObject({ year: 1975, yearSource: "claude", yearConfidence: "high", startMs: 52_000, startSource: "claude" });
  });

  it("falls back to the Spotify year when the model year is missing or absurd", () => {
    const missing = toSongRecord(
      track,
      { track_id: "t1", year: null, year_confidence: "low", start_ms: null, start_confidence: "low", notes: "" },
      "claude",
    );
    expect(missing).toMatchObject({ year: 2011, yearSource: "spotify_fallback", yearConfidence: "low", startMs: 45_000, startSource: "heuristic" });

    const absurd = toSongRecord(
      track,
      { track_id: "t1", year: 1850, year_confidence: "high", start_ms: 10, start_confidence: "high", notes: "" },
      "claude_web",
    );
    expect(absurd.yearSource).toBe("spotify_fallback");
  });

  it("ignores a low-confidence start and clamps a late one", () => {
    const low = toSongRecord(
      track,
      { track_id: "t1", year: 2011, year_confidence: "high", start_ms: 90_000, start_confidence: "low", notes: "" },
      "claude",
    );
    expect(low.startSource).toBe("heuristic");
    const late = toSongRecord(
      track,
      { track_id: "t1", year: 2011, year_confidence: "high", start_ms: 239_000, start_confidence: "high", notes: "" },
      "claude",
    );
    expect(late.startMs).toBe(220_000);
  });
});

describe("needsVerification", () => {
  it("flags null, low-confidence and implausible years", () => {
    const base = { track_id: "t1", start_ms: null, start_confidence: "low" as const, notes: "" };
    expect(needsVerification({ ...base, year: null, year_confidence: "high" })).toBe(true);
    expect(needsVerification({ ...base, year: 1999, year_confidence: "low" })).toBe(true);
    expect(needsVerification({ ...base, year: 3000, year_confidence: "high" })).toBe(true);
    expect(needsVerification({ ...base, year: 1999, year_confidence: "medium" })).toBe(false);
  });
});

describe("fallbackRecord", () => {
  it("is flagged unverified and uses the Spotify year", () => {
    const rec = fallbackRecord(track, "boom");
    expect(rec.yearSource).toBe("spotify_fallback");
    expect(rec.year).toBe(2011);
    expect(rec.notes).toContain("boom");
  });
});
