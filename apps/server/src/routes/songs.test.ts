import type { SongRecord } from "@yeetster/shared";
import { describe, expect, it } from "vitest";
import { buildLibraryDeck } from "./songs.js";

function record(trackId: string, overrides: Partial<SongRecord> = {}): SongRecord {
  return {
    trackId,
    title: `Song ${trackId}`,
    artists: ["A"],
    album: "Album",
    durationMs: 200_000,
    spotifyReleaseDate: "2011-05-01",
    year: 1984,
    yearConfidence: "high",
    yearSource: "claude",
    startMs: 30_000,
    startSource: "manual",
    notes: "",
    updatedAt: "2026-09-19T10:00:00.000Z",
    ...overrides,
  };
}

describe("buildLibraryDeck (Yeetbox)", () => {
  it("leaves out unverified years and counts them", () => {
    const deck = buildLibraryDeck([
      record("a"),
      record("b", { yearSource: "spotify_fallback" }),
      record("c", { yearSource: "claude_web" }),
      record("d", { yearSource: "manual" }),
    ]);
    expect(deck.songs.map((s) => s.trackId)).toEqual(["a", "c", "d"]);
    expect(deck.unverified).toBe(1);
  });

  it("turns a library row into a playable song", () => {
    const [song] = buildLibraryDeck([record("4u7EnebtmKWzUH433cf5Qv", { coverUrl: "cover" })]).songs;
    expect(song).toMatchObject({
      uri: "spotify:track:4u7EnebtmKWzUH433cf5Qv",
      year: 1984,
      spotifyReleaseYear: 2011,
      startMs: 30_000,
      startSource: "manual",
      coverUrl: "cover",
    });
    expect(buildLibraryDeck([record("x")]).songs[0]).not.toHaveProperty("coverUrl");
  });

  it("is empty for an empty library", () => {
    expect(buildLibraryDeck([])).toEqual({ songs: [], unverified: 0 });
  });
});
