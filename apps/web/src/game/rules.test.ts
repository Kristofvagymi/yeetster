import type { Song } from "@yeetster/shared";
import { describe, expect, it } from "vitest";
import { gameReducer, initialGameState } from "./reducer";
import {
  correctSlotRange,
  isDeckTight,
  isPlacementCorrect,
  maxReachableTarget,
  minimumDeckSize,
  rankTeams,
  resolveAfterTurn,
  shuffle,
} from "./rules";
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

function team(id: string, years: number[]): Team {
  return { id, name: id.toUpperCase(), color: "#000", startTrackId: "", eliminated: false, rerollsLeft: null, timeline: years.map((y) => song(y)) };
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
    const teams = [team("a", [1, 2]), team("b", [1, 2, 3]), team("c", [1, 2])];
    expect(rankTeams(teams).map((r) => [r.team.id, r.rank])).toEqual([
      ["b", 1],
      ["a", 2],
      ["c", 2],
    ]);
  });
});

describe("resolveAfterTurn", () => {
  const teams = [team("a", [1, 2]), team("b", [1]), team("c", [1, 2])];

  it("just rotates while nobody has reached the target", () => {
    expect(resolveAfterTurn(teams, 2, "normal")).toEqual({ kind: "continue", nextTeamIndex: 0, roundOver: true });
    expect(resolveAfterTurn(teams, 0, "lastRound")).toEqual({ kind: "continue", nextTeamIndex: 1, roundOver: false });
  });

  it("at the wrap of a last round: one leader wins, several go to a tiebreaker, the rest are out", () => {
    expect(resolveAfterTurn([team("a", [1, 2]), team("b", [1])], 1, "lastRound")).toEqual({ kind: "win", winnerTeamId: "a" });
    expect(resolveAfterTurn(teams, 2, "lastRound")).toEqual({
      kind: "tiebreaker",
      contenderIds: ["a", "c"],
      eliminatedIds: ["b"],
      nextTeamIndex: 0,
    });
  });

  it("skips eliminated teams when rotating and when deciding the wrap", () => {
    const withOut = [team("a", [1, 2]), { ...team("b", [1]), eliminated: true }, team("c", [1, 2])];
    expect(resolveAfterTurn(withOut, 0, "tiebreaker")).toEqual({ kind: "continue", nextTeamIndex: 2, roundOver: false });
    expect(resolveAfterTurn(withOut, 2, "tiebreaker").kind).toBe("tiebreaker");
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

// A rng that always returns just under 1 leaves the deck in the given order.
const noShuffle = () => 0.999999;

describe("gameReducer - a full turn cycle", () => {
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

  it("reroll discards the song, keeps the turn and respects the budget", () => {
    let s = gameReducer(initialGameState, {
      type: "START_GAME",
      songs,
      teams: [
        { name: "A", color: "#f00" },
        { name: "B", color: "#0f0" },
      ],
      targetCards: 3,
      rerollsPerTeam: 1,
      rng: noShuffle,
    });
    expect(s.teams[0].rerollsLeft).toBe(1);
    s = gameReducer(s, { type: "REROLL" });
    expect(s.activeTeamIndex).toBe(0); // still A's turn
    expect(s.turn?.song.trackId).toBe("draw-2");
    expect(s.discard.map((x) => x.trackId)).toEqual(["draw-1"]);
    expect(s.teams[0].rerollsLeft).toBe(0);
    expect(gameReducer(s, { type: "REROLL" })).toBe(s); // budget exhausted -> no-op
    expect(start().teams[0].rerollsLeft).toBeNull(); // default is unlimited
  });

  it("keeps autoplay in the config, on unless switched off", () => {
    expect(start().config.autoplayNext).toBe(true);
    const s = gameReducer(initialGameState, {
      type: "START_GAME",
      songs,
      teams: [{ name: "A", color: "#f00" }],
      targetCards: 3,
      autoplayNext: false,
      rng: noShuffle,
    });
    expect(s.config.autoplayNext).toBe(false);
  });

  it("ends by deck exhaustion with shared ranks", () => {
    let s = start();
    s = gameReducer(s, { type: "MOVE_CARD", slotIndex: 1 });
    s = gameReducer(s, { type: "LOCK" });
    s = gameReducer(s, { type: "REVEAL_DONE" }); // A: 1990, 1995
    s = gameReducer(s, { type: "NEXT_TEAM" }); // B draws 1980
    s = gameReducer(s, { type: "REROLL" }); // B rerolls, draws 2010
    expect(s.turn?.song.trackId).toBe("draw-3");
    s = gameReducer(s, { type: "MOVE_CARD", slotIndex: 1 });
    s = gameReducer(s, { type: "LOCK" });
    s = gameReducer(s, { type: "REVEAL_DONE" }); // B: 2000, 2010
    s = gameReducer(s, { type: "NEXT_TEAM" }); // deck empty -> finished
    expect(s.phase).toBe("finished");
    expect(s.winnerTeamId).toBeUndefined();
    expect(rankTeams(s.teams).map((r) => r.rank)).toEqual([1, 1]);
  });

  it("END_GAME finishes with the fixed cards only and no winner, from any in-game phase", () => {
    let s = start();
    s = gameReducer(s, { type: "MOVE_CARD", slotIndex: 1 });
    s = gameReducer(s, { type: "LOCK" });
    s = gameReducer(s, { type: "REVEAL_DONE" }); // A: 1990, 1995
    const ended = gameReducer(s, { type: "END_GAME" });
    expect(ended.phase).toBe("finished");
    expect(ended.endedEarly).toBe(true);
    expect(ended.winnerTeamId).toBeUndefined();
    expect(ended.turn).toBeNull();
    expect(rankTeams(ended.teams).map((r) => [r.team.name, r.cards])).toEqual([
      ["A", 2],
      ["B", 1],
    ]);

    // Mid-placement and mid-reveal: the unrevealed card does not count.
    let listening = gameReducer(s, { type: "NEXT_TEAM" });
    listening = gameReducer(listening, { type: "MOVE_CARD", slotIndex: 0 });
    expect(gameReducer(listening, { type: "END_GAME" }).teams[1].timeline).toHaveLength(1);
    const locked = gameReducer(listening, { type: "LOCK" });
    expect(locked.phase).toBe("locked");
    expect(gameReducer(locked, { type: "END_GAME" }).teams[1].timeline).toHaveLength(1);
  });

  it("END_GAME is a no-op outside a running game, and the flag does not outlive the game", () => {
    expect(gameReducer(initialGameState, { type: "END_GAME" })).toBe(initialGameState);
    const ended = gameReducer(start(), { type: "END_GAME" });
    expect(gameReducer(ended, { type: "END_GAME" })).toBe(ended);
    expect(gameReducer(ended, { type: "NEW_GAME" }).endedEarly).toBeUndefined();
    const again = gameReducer(ended, { type: "START_GAME", songs, teams: ended.lastTeams, ...ended.config, rng: noShuffle });
    expect(again.phase).toBe("listening");
    expect(again.endedEarly).toBeUndefined();
  });
});

describe("gameReducer - end of game: last round and tiebreaker", () => {
  const drafts = [
    { name: "A", color: "#f00" },
    { name: "B", color: "#0f0" },
    { name: "C", color: "#00f" },
  ];

  // Start cards are all 1990 and each draw is older than everything before it,
  // so "correct" is always gap 0 and "wrong" is always the last gap (after 1990).
  const songs = [
    song(1990, "sa"),
    song(1990, "sb"),
    song(1990, "sc"),
    song(1958, "d1"),
    song(1957, "d2"),
    song(1956, "d3"),
    song(1955, "d4"),
    song(1954, "d5"),
    song(1953, "d6"),
    song(1952, "d7"),
    song(1951, "d8"),
    song(1950, "d9"),
  ];

  function play(s: GameState, outcome: "correct" | "wrong"): GameState {
    const t = s.teams[s.activeTeamIndex];
    const slot = outcome === "correct" ? 0 : t.timeline.length;
    s = gameReducer(s, { type: "MOVE_CARD", slotIndex: slot });
    s = gameReducer(s, { type: "LOCK" });
    s = gameReducer(s, { type: "REVEAL_DONE" });
    expect(s.turn?.result).toBe(outcome);
    return s;
  }

  const begin = () => gameReducer(initialGameState, { type: "START_GAME", songs, teams: drafts, targetCards: 2, rng: noShuffle });

  it("the round is played to the end and a unique leader wins", () => {
    let s = begin();
    s = play(s, "correct"); // A reaches 2
    expect(s.stage).toBe("lastRound");
    expect(s.phase).toBe("revealed");
    s = gameReducer(s, { type: "NEXT_TEAM" }); // B still plays
    expect(s.phase).toBe("listening");
    expect(s.activeTeamIndex).toBe(1);
    s = play(s, "wrong");
    s = gameReducer(s, { type: "NEXT_TEAM" }); // C still plays
    expect(s.activeTeamIndex).toBe(2);
    s = play(s, "wrong");
    s = gameReducer(s, { type: "NEXT_TEAM" }); // round over: A alone at 2
    expect(s.phase).toBe("finished");
    expect(s.winnerTeamId).toBe(s.teams[0].id);
  });

  it("a tie at the target starts a tiebreaker and eliminates the rest", () => {
    let s = begin();
    s = play(s, "correct"); // A 2
    s = gameReducer(s, { type: "NEXT_TEAM" });
    s = play(s, "wrong"); // B 1
    s = gameReducer(s, { type: "NEXT_TEAM" });
    s = play(s, "correct"); // C 2
    expect(resolveAfterTurn(s.teams, s.activeTeamIndex, s.stage).kind).toBe("tiebreaker");
    s = gameReducer(s, { type: "NEXT_TEAM" });
    expect(s.stage).toBe("tiebreaker");
    expect(s.tiebreakerRound).toBe(1);
    expect(s.teams.map((t) => t.eliminated)).toEqual([false, true, false]);
    expect(s.announcement?.contenderIds).toEqual([s.teams[0].id, s.teams[2].id]);
    expect(s.announcement?.eliminatedIds).toEqual([s.teams[1].id]);
    expect(s.activeTeamIndex).toBe(0); // A opens the tiebreaker
    expect(s.phase).toBe("listening");

    // Tiebreaker round 1: A scores, C misses -> A wins at the wrap.
    s = play(s, "correct"); // A 3
    s = gameReducer(s, { type: "NEXT_TEAM" });
    expect(s.activeTeamIndex).toBe(2); // B is skipped
    s = play(s, "wrong"); // C 2
    s = gameReducer(s, { type: "NEXT_TEAM" });
    expect(s.phase).toBe("finished");
    expect(s.winnerTeamId).toBe(s.teams[0].id);
  });

  it("when every contender misses (or scores) the tiebreaker continues with another round", () => {
    let s = begin();
    s = play(s, "correct"); // A 2
    s = gameReducer(s, { type: "NEXT_TEAM" });
    s = play(s, "correct"); // B 2
    s = gameReducer(s, { type: "NEXT_TEAM" });
    s = play(s, "correct"); // C 2
    s = gameReducer(s, { type: "NEXT_TEAM" }); // three-way tiebreaker
    expect(s.stage).toBe("tiebreaker");
    expect(s.teams.every((t) => !t.eliminated)).toBe(true);

    s = play(s, "wrong");
    s = gameReducer(s, { type: "NEXT_TEAM" });
    s = play(s, "wrong");
    s = gameReducer(s, { type: "NEXT_TEAM" });
    s = play(s, "wrong");
    s = gameReducer(s, { type: "NEXT_TEAM" }); // all still tied at 2 -> round 2
    expect(s.phase).toBe("listening");
    expect(s.tiebreakerRound).toBe(2);
    expect(s.announcement?.round).toBe(2);

    s = play(s, "correct"); // A 3
    s = gameReducer(s, { type: "NEXT_TEAM" });
    s = play(s, "correct"); // B 3
    s = gameReducer(s, { type: "NEXT_TEAM" });
    s = play(s, "wrong"); // C 2
    s = gameReducer(s, { type: "NEXT_TEAM" }); // C out, A vs B in round 3
    expect(s.tiebreakerRound).toBe(3);
    expect(s.teams.map((t) => t.eliminated)).toEqual([false, false, true]);
  });

  it("a solo game still ends as soon as the target is reached", () => {
    let s = gameReducer(initialGameState, { type: "START_GAME", songs, teams: [drafts[0]], targetCards: 2, rng: noShuffle });
    s = play(s, "correct");
    s = gameReducer(s, { type: "NEXT_TEAM" });
    expect(s.phase).toBe("finished");
    expect(s.winnerTeamId).toBe(s.teams[0].id);
  });
});
