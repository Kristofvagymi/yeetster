import type { Song } from "@yeetster/shared";
import { describe, expect, it } from "vitest";
import { gameReducer, initialGameState } from "./reducer";
import { correctSlotRange, isDeckTight, isPlacementCorrect, maxReachableTarget, minimumDeckSize, rankTeams, shuffle } from "./rules";
import type { GameState, Team } from "./types";

function song(year: number, id = `s${year}-${Math.random().toString(36).slice(2, 6)}`): Song {
  return {
    trackId: id,
    uri: `spotify:track:${id}`,
    title: `Song ${year}`,
    artists: ["Artist"],
    album: "Album",
    albumType: "album",
    spotifyReleaseDate: String(year),
    spotifyReleaseYear: year,
    durationMs: 200_000,
    year,
    yearSource: "claude",
    yearConfidence: "high",
    startMs: 30_000,
    startSource: "claude",
    notes: "",
  };
}

const timeline = [song(1978), song(1995)];

describe("isPlacementCorrect", () => {
  it("matches the worked examples from the business rules", () => {
    expect(isPlacementCorrect(timeline, 1, 1985)).toBe(true);
    expect(isPlacementCorrect(timeline, 0, 1985)).toBe(false);
    expect(isPlacementCorrect(timeline, 1, 1995)).toBe(true); // equal year, left of it
    expect(isPlacementCorrect(timeline, 2, 1995)).toBe(true); // equal year, right of it
    expect(isPlacementCorrect([song(2003)], 0, 1960)).toBe(true);
    expect(isPlacementCorrect([song(1990)], 1, 2015)).toBe(true);
    expect(isPlacementCorrect(timeline, 3, 2000)).toBe(false); // out of range
  });
});

describe("correctSlotRange", () => {
  it("returns the inclusive range of valid gaps", () => {
    expect(correctSlotRange(timeline, 1985)).toEqual({ min: 1, max: 1 });
    expect(correctSlotRange(timeline, 1995)).toEqual({ min: 1, max: 2 });
    expect(correctSlotRange(timeline, 1950)).toEqual({ min: 0, max: 0 });
    expect(correctSlotRange(timeline, 2020)).toEqual({ min: 2, max: 2 });
    expect(correctSlotRange([], 2000)).toEqual({ min: 0, max: 0 });
  });
});

describe("deck size helpers", () => {
  it("hard minimum is one start card per team plus one to play", () => {
    expect(minimumDeckSize(3)).toBe(4);
  });

  it("maxReachableTarget: 8 songs, 2 teams -> 4 (6 draws round-robin, leader gets 3 + start card)", () => {
    expect(maxReachableTarget(8, 2)).toBe(4);
    expect(maxReachableTarget(8, 1)).toBe(8); // solo: every card can be yours
    expect(maxReachableTarget(8, 3)).toBe(3); // 5 draws over 3 teams -> leader gets 2 + start
    expect(maxReachableTarget(100, 2)).toBe(50);
    expect(maxReachableTarget(1, 2)).toBe(0); // fewer songs than teams
  });

  it("isDeckTight: 8 songs, 2 teams is comfortable at 3, tight at 4", () => {
    expect(isDeckTight(8, 2, 2)).toBe(false);
    expect(isDeckTight(8, 2, 3)).toBe(false);
    expect(isDeckTight(8, 2, 4)).toBe(true);
    expect(isDeckTight(30, 2, 10)).toBe(false);
    expect(isDeckTight(20, 2, 10)).toBe(true);
  });
});

describe("rankTeams", () => {
  it("shares ranks on ties", () => {
    const teams: Team[] = [
      { id: "a", name: "A", color: "#000", startTrackId: "", timeline: [song(1), song(2)] },
      { id: "b", name: "B", color: "#000", startTrackId: "", timeline: [song(1), song(2), song(3)] },
      { id: "c", name: "C", color: "#000", startTrackId: "", timeline: [song(1), song(2)] },
    ];
    expect(rankTeams(teams).map((r) => [r.team.id, r.rank])).toEqual([
      ["b", 1],
      ["a", 2],
      ["c", 2],
    ]);
  });
});

describe("shuffle", () => {
  it("is a permutation and deterministic for a given rng", () => {
    const items = [1, 2, 3, 4, 5, 6];
    const alwaysFirst = () => 0; // every step swaps with index 0 -> clearly not the identity
    const a = shuffle(items, alwaysFirst);
    const b = shuffle(items, alwaysFirst);
    expect([...a].sort()).toEqual(items);
    expect(a).not.toEqual(items);
    expect(a).toEqual(b);
    expect(items).toEqual([1, 2, 3, 4, 5, 6]); // input untouched
  });
});

describe("gameReducer - a full turn cycle", () => {
  // Identity rng keeps the deck in the given order: Math.floor(0 * (i+1)) = 0 swaps out[i] with out[0].
  // Use a rng that always returns just under 1 so no element moves.
  const noShuffle = () => 0.999999;
  const songs = [song(1990, "start-a"), song(2000, "start-b"), song(1995, "draw-1"), song(1980, "draw-2"), song(2010, "draw-3")];

  function start(): GameState {
    return gameReducer(initialGameState, {
      type: "START_GAME",
      songs,
      teams: [
        { name: "A", color: "#f00" },
        { name: "B", color: "#0f0" },
      ],
      targetCards: 3,
      rng: noShuffle,
    });
  }

  it("deals one start card per team and draws for team 1", () => {
    const s = start();
    expect(s.phase).toBe("listening");
    expect(s.teams[0].timeline.map((x) => x.year)).toEqual([1990]);
    expect(s.teams[1].timeline.map((x) => x.year)).toEqual([2000]);
    expect(s.turn?.song.trackId).toBe("draw-1");
    expect(s.deck.map((x) => x.trackId)).toEqual(["draw-2", "draw-3"]);
  });

  it("refuses to lock without a placement", () => {
    const s = start();
    expect(gameReducer(s, { type: "LOCK" })).toBe(s);
  });

  it("correct placement stays, wrong placement is discarded, and the next team follows", () => {
    let s = start();
    s = gameReducer(s, { type: "MOVE_CARD", slotIndex: 1 }); // 1995 after 1990: correct
    s = gameReducer(s, { type: "LOCK" });
    expect(s.phase).toBe("locked");
    expect(s.turn?.result).toBe("correct");
    s = gameReducer(s, { type: "REVEAL_DONE" });
    expect(s.phase).toBe("revealed");
    expect(s.teams[0].timeline.map((x) => x.year)).toEqual([1990, 1995]);

    s = gameReducer(s, { type: "NEXT_TEAM" });
    expect(s.activeTeamIndex).toBe(1);
    expect(s.turn?.song.trackId).toBe("draw-2"); // 1980
    s = gameReducer(s, { type: "MOVE_CARD", slotIndex: 1 }); // after 2000: wrong
    s = gameReducer(s, { type: "LOCK" });
    expect(s.turn?.result).toBe("wrong");
    expect(s.turn?.correctSlotIndex).toBe(0);
    s = gameReducer(s, { type: "REVEAL_DONE" });
    expect(s.teams[1].timeline.map((x) => x.year)).toEqual([2000]);
    expect(s.discard.map((x) => x.trackId)).toEqual(["draw-2"]);
  });

  it("a year override re-evaluates the placement both ways", () => {
    let s = start();
    s = gameReducer(s, { type: "MOVE_CARD", slotIndex: 0 }); // 1995 before 1990: wrong
    s = gameReducer(s, { type: "LOCK" });
    s = gameReducer(s, { type: "REVEAL_DONE" });
    expect(s.turn?.result).toBe("wrong");

    s = gameReducer(s, { type: "OVERRIDE_YEAR", year: 1985 }); // now it belongs before 1990
    expect(s.turn?.result).toBe("correct");
    expect(s.teams[0].timeline.map((x) => x.year)).toEqual([1985, 1990]);
    expect(s.discard).toHaveLength(0);
    expect(s.songs.find((x) => x.trackId === "draw-1")?.year).toBe(1985);

    s = gameReducer(s, { type: "OVERRIDE_YEAR", year: 1999 }); // and back to wrong
    expect(s.turn?.result).toBe("wrong");
    expect(s.teams[0].timeline.map((x) => x.year)).toEqual([1990]);
    expect(s.discard.map((x) => x.trackId)).toEqual(["draw-1"]);
  });

  it("wins immediately when the target is reached and finishes on NEXT_TEAM", () => {
    let s = start();
    s = gameReducer(s, { type: "MOVE_CARD", slotIndex: 1 });
    s = gameReducer(s, { type: "LOCK" });
    s = gameReducer(s, { type: "REVEAL_DONE" }); // A: 1990, 1995
    s = gameReducer(s, { type: "NEXT_TEAM" }); // B draws 1980
    s = gameReducer(s, { type: "SKIP_SONG" }); // B skips, draws 2010
    expect(s.turn?.song.trackId).toBe("draw-3");
    expect(s.discard.map((x) => x.trackId)).toEqual(["draw-2"]);
    s = gameReducer(s, { type: "MOVE_CARD", slotIndex: 1 });
    s = gameReducer(s, { type: "LOCK" });
    s = gameReducer(s, { type: "REVEAL_DONE" }); // B: 2000, 2010
    s = gameReducer(s, { type: "NEXT_TEAM" }); // deck empty -> finished
    expect(s.phase).toBe("finished");
    expect(s.winnerTeamId).toBeUndefined();
    expect(rankTeams(s.teams).map((r) => r.rank)).toEqual([1, 1]);
  });

  it("sets the winner at target and NEXT_TEAM ends the game", () => {
    const many = [song(1990, "a"), song(2000, "b"), song(1995, "c"), song(1999, "d"), song(1980, "e"), song(2010, "f")];
    let s = gameReducer(initialGameState, {
      type: "START_GAME",
      songs: many,
      teams: [{ name: "A", color: "#f00" }, { name: "B", color: "#0f0" }],
      targetCards: 2,
      rng: noShuffle,
    });
    s = gameReducer(s, { type: "MOVE_CARD", slotIndex: 1 });
    s = gameReducer(s, { type: "LOCK" });
    s = gameReducer(s, { type: "REVEAL_DONE" });
    expect(s.winnerTeamId).toBe(s.teams[0].id);
    s = gameReducer(s, { type: "NEXT_TEAM" });
    expect(s.phase).toBe("finished");
  });
});
