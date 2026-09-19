import { describe, expect, it } from "vitest";
import { filterTracks, parsePlaylistInput, releaseYear } from "./playlists.js";

const ID = "37i9dQZF1DXcBWIGoYBM5M";

describe("parsePlaylistInput", () => {
  it("accepts every form a user might paste", () => {
    expect(parsePlaylistInput(`https://open.spotify.com/playlist/${ID}?si=abc123`)).toBe(ID);
    expect(parsePlaylistInput(`https://open.spotify.com/intl-de/playlist/${ID}`)).toBe(ID);
    expect(parsePlaylistInput(`  https://open.spotify.com/playlist/${ID}/  `)).toBe(ID);
    expect(parsePlaylistInput(`spotify:playlist:${ID}`)).toBe(ID);
    expect(parsePlaylistInput(ID)).toBe(ID);
  });

  it("rejects things that are not playlists", () => {
    expect(parsePlaylistInput("")).toBeNull();
    expect(parsePlaylistInput("https://open.spotify.com/album/" + ID)).toBeNull();
    expect(parsePlaylistInput("https://example.com/playlist/" + ID)).toBeNull();
    expect(parsePlaylistInput("not a link")).toBeNull();
    expect(parsePlaylistInput("spotify:playlist:tooshort")).toBeNull();
  });
});

describe("releaseYear", () => {
  it("handles all Spotify precisions", () => {
    expect(releaseYear("1975-10-31")).toBe(1975);
    expect(releaseYear("1975-10")).toBe(1975);
    expect(releaseYear("1975")).toBe(1975);
    expect(releaseYear("")).toBe(0);
  });
});

function item(overrides: Record<string, unknown> = {}, trackOverrides: Record<string, unknown> = {}) {
  return {
    is_local: false,
    item: {
      id: "a".repeat(22),
      uri: "spotify:track:" + "a".repeat(22),
      name: "Song",
      type: "track",
      duration_ms: 200_000,
      artists: [{ name: "Artist" }],
      album: {
        name: "Album",
        release_date: "1999-01-01",
        release_date_precision: "day",
        album_type: "album",
        images: [{ url: "big", width: 640, height: 640 }, { url: "small", width: 64, height: 64 }],
      },
      ...trackOverrides,
    },
    ...overrides,
  } as Parameters<typeof filterTracks>[0][number];
}

describe("filterTracks", () => {
  it("keeps normal tracks and maps their fields", () => {
    const { playable, skipped } = filterTracks([item()]);
    expect(skipped).toEqual([]);
    expect(playable).toHaveLength(1);
    expect(playable[0]).toMatchObject({
      trackId: "a".repeat(22),
      title: "Song",
      artists: ["Artist"],
      albumType: "album",
      spotifyReleaseYear: 1999,
      coverUrl: "big",
    });
  });

  it("skips local files, episodes, removed, short and duplicate tracks with counts", () => {
    const items = [
      item(),
      item(), // duplicate id
      item({ is_local: true }),
      item({}, { type: "episode", id: "b".repeat(22) }),
      item({ item: null }),
      item({}, { id: "c".repeat(22), duration_ms: 10_000 }),
      item({}, { id: "d".repeat(22), is_playable: false }),
    ];
    const { playable, skipped } = filterTracks(items);
    expect(playable).toHaveLength(1);
    const counts = Object.fromEntries(skipped.map((s) => [s.reason, s.count]));
    expect(counts).toEqual({ duplicate: 1, local_file: 1, episode: 1, unavailable: 2, too_short: 1 });
  });

  it("normalises unknown album types", () => {
    const { playable } = filterTracks([item({}, { album: { name: "x", release_date: "2001", release_date_precision: "year", album_type: "ep", images: [] } })]);
    expect(playable[0].albumType).toBe("album");
    expect(playable[0].coverUrl).toBeUndefined();
  });
});

describe("filterTracks - legacy response shape", () => {
  it("still reads rows that use the old `track` wrapper key", () => {
    const legacy = item();
    const row = { is_local: false, track: legacy.item } as unknown as Parameters<typeof filterTracks>[0][number];
    const { playable } = filterTracks([row]);
    expect(playable).toHaveLength(1);
    expect(playable[0].trackId).toBe("a".repeat(22));
  });
});
