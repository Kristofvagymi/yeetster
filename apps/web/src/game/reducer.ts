import type { Song } from "@yeetster/shared";
import { correctSlotRange, insertAt, isPlacementCorrect, removeAt, resolveAfterTurn, shuffle } from "./rules";
import type { GameState, LogEntry, Team, TeamDraft } from "./types";

export type GameAction =
  | {
      type: "START_GAME";
      songs: Song[];
      teams: TeamDraft[];
      targetCards: number;
      rerollsPerTeam?: number | null;
      autoplayNext?: boolean;
      rng?: () => number;
    }
  | { type: "MOVE_CARD"; slotIndex: number | null }
  | { type: "LOCK" }
  | { type: "REVEAL_DONE" }
  | { type: "OVERRIDE_YEAR"; year: number }
  /** Draw a different song and keep the turn (song heard last game, or it will not play). */
  | { type: "REROLL" }
  | { type: "NEXT_TEAM" }
  /** Host stops a running game: straight to the final standings, no winner. */
  | { type: "END_GAME" }
  | { type: "NEW_GAME" }
  | { type: "UPDATE_TEAM"; teamId: string; name?: string; color?: string }
  /** A library edit: updates the song pool, the deck and the current unrevealed card - never placed cards. */
  | { type: "PATCH_SONG"; trackId: string; year?: number; startMs?: number };

export const initialGameState: GameState = {
  phase: "setup",
  stage: "normal",
  config: { targetCards: 10, rerollsPerTeam: null, autoplayNext: true },
  teams: [],
  activeTeamIndex: 0,
  deck: [],
  discard: [],
  turn: null,
  tiebreakerRound: 0,
  announcement: null,
  log: [],
  songs: [],
  lastTeams: [],
};

let logSeq = 0;
let announcementSeq = 0;

function log(state: GameState, teamName: string, text: string, kind: LogEntry["kind"]): LogEntry[] {
  return [{ id: ++logSeq, teamName, text, kind }, ...state.log].slice(0, 50);
}

function activeTeam(state: GameState): Team {
  return state.teams[state.activeTeamIndex];
}

function replaceTeam(teams: Team[], next: Team): Team[] {
  return teams.map((t) => (t.id === next.id ? next : t));
}

function songLabel(song: Song): string {
  return `${song.artists.join(", ")} - ${song.title} (${song.year})`;
}

function names(state: GameState, ids: string[]): string {
  return ids.map((id) => state.teams.find((t) => t.id === id)?.name ?? "?").join(", ");
}

/** Draws the next song for the active team, or ends the game when the deck is empty. */
function drawTurn(state: GameState): GameState {
  if (state.deck.length === 0) {
    return {
      ...state,
      phase: "finished",
      turn: null,
      log: log(state, "", "The deck is empty - final standings.", "info"),
    };
  }
  const [song, ...deck] = state.deck;
  return {
    ...state,
    phase: "listening",
    deck,
    turn: { teamId: activeTeam(state).id, song, slotIndex: null },
  };
}

/** Marks the stage once a team first reaches the target; the round is then played to its end. */
function afterCardsChanged(state: GameState, team: Team): GameState {
  if (state.stage === "normal" && team.timeline.length >= state.config.targetCards) {
    return {
      ...state,
      stage: "lastRound",
      log: log(state, team.name, `reached ${state.config.targetCards} cards - the round is played to the end`, "info"),
    };
  }
  return state;
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case "START_GAME": {
      const deck = shuffle(action.songs, action.rng);
      const rerolls = action.rerollsPerTeam === undefined ? null : action.rerollsPerTeam;
      const teams: Team[] = action.teams.map((draft, i) => ({
        id: `team-${i + 1}-${Math.random().toString(36).slice(2, 8)}`,
        name: draft.name.trim() || `Team ${i + 1}`,
        color: draft.color,
        timeline: [],
        startTrackId: "",
        eliminated: false,
        rerollsLeft: rerolls,
      }));
      if (deck.length < teams.length + 1 || teams.length === 0) return state;
      for (const team of teams) {
        const start = deck.shift() as Song;
        team.timeline = [start];
        team.startTrackId = start.trackId;
      }
      const started: GameState = {
        ...initialGameState,
        phase: "listening",
        stage: "normal",
        config: { targetCards: action.targetCards, rerollsPerTeam: rerolls, autoplayNext: action.autoplayNext ?? true },
        teams,
        activeTeamIndex: 0,
        deck,
        discard: [],
        turn: null,
        tiebreakerRound: 0,
        announcement: null,
        songs: action.songs,
        lastTeams: action.teams,
        log: [],
      };
      return drawTurn(started);
    }

    case "MOVE_CARD": {
      if (state.phase !== "listening" || !state.turn) return state;
      const max = activeTeam(state).timeline.length;
      const slotIndex =
        action.slotIndex === null ? null : Math.min(Math.max(0, Math.round(action.slotIndex)), max);
      return { ...state, turn: { ...state.turn, slotIndex } };
    }

    case "LOCK": {
      if (state.phase !== "listening" || !state.turn || state.turn.slotIndex === null) return state;
      const team = activeTeam(state);
      const { song, slotIndex } = state.turn;
      const result = isPlacementCorrect(team.timeline, slotIndex, song.year) ? "correct" : "wrong";
      return {
        ...state,
        phase: "locked",
        turn: { ...state.turn, result, correctSlotIndex: correctSlotRange(team.timeline, song.year).min },
      };
    }

    case "REVEAL_DONE": {
      if (state.phase !== "locked" || !state.turn || state.turn.slotIndex === null) return state;
      const team = activeTeam(state);
      const { song, slotIndex, result } = state.turn;
      if (result === "correct") {
        const updated: Team = { ...team, timeline: insertAt(team.timeline, slotIndex, song) };
        const next: GameState = {
          ...state,
          phase: "revealed",
          teams: replaceTeam(state.teams, updated),
          log: log(state, team.name, `placed ${songLabel(song)} correctly`, "correct"),
        };
        return afterCardsChanged(next, updated);
      }
      return {
        ...state,
        phase: "revealed",
        discard: [...state.discard, song],
        log: log(state, team.name, `misplaced ${songLabel(song)}`, "wrong"),
      };
    }

    case "OVERRIDE_YEAR": {
      if (state.phase !== "revealed" || !state.turn || state.turn.slotIndex === null) return state;
      const team = activeTeam(state);
      const { slotIndex, result } = state.turn;
      const song: Song = { ...state.turn.song, year: action.year, yearSource: "manual", yearConfidence: "high" };

      // Evaluate against the timeline as it was before this turn's card went in.
      const baseline = result === "correct" ? removeAt(team.timeline, slotIndex) : team.timeline;
      const nowCorrect = isPlacementCorrect(baseline, slotIndex, song.year);
      const timeline = nowCorrect ? insertAt(baseline, slotIndex, song) : baseline;
      const updated: Team = { ...team, timeline };
      const discard = nowCorrect
        ? state.discard.filter((s) => s.trackId !== song.trackId)
        : state.discard.some((s) => s.trackId === song.trackId)
          ? state.discard
          : [...state.discard, song];

      const next: GameState = {
        ...state,
        teams: replaceTeam(state.teams, updated),
        discard,
        songs: state.songs.map((s) => (s.trackId === song.trackId ? { ...s, year: song.year, yearSource: "manual" } : s)),
        turn: {
          ...state.turn,
          song,
          result: nowCorrect ? "correct" : "wrong",
          correctSlotIndex: correctSlotRange(baseline, song.year).min,
        },
        log: log(
          state,
          team.name,
          `year corrected to ${song.year} - placement is now ${nowCorrect ? "correct" : "wrong"}`,
          nowCorrect ? "correct" : "wrong",
        ),
      };
      return afterCardsChanged(next, updated);
    }

    case "REROLL": {
      if (state.phase !== "listening" || !state.turn) return state;
      const team = activeTeam(state);
      if (team.rerollsLeft !== null && team.rerollsLeft <= 0) return state;
      const updated: Team = { ...team, rerollsLeft: team.rerollsLeft === null ? null : team.rerollsLeft - 1 };
      const rerolled: GameState = {
        ...state,
        teams: replaceTeam(state.teams, updated),
        discard: [...state.discard, state.turn.song],
        log: log(state, team.name, `rerolled ${songLabel(state.turn.song)}`, "reroll"),
      };
      return drawTurn(rerolled);
    }

    case "NEXT_TEAM": {
      if (state.phase !== "revealed") return state;
      const resolution = resolveAfterTurn(state.teams, state.activeTeamIndex, state.stage);
      if (resolution.kind === "win") {
        return {
          ...state,
          phase: "finished",
          turn: null,
          winnerTeamId: resolution.winnerTeamId,
          log: log(state, names(state, [resolution.winnerTeamId]), "wins the game!", "correct"),
        };
      }
      if (resolution.kind === "tiebreaker") {
        const eliminated = new Set(resolution.eliminatedIds);
        const round = state.tiebreakerRound + 1;
        const withEliminations: GameState = {
          ...state,
          stage: "tiebreaker",
          tiebreakerRound: round,
          teams: state.teams.map((t) => (eliminated.has(t.id) ? { ...t, eliminated: true } : t)),
          activeTeamIndex: resolution.nextTeamIndex,
          turn: null,
          announcement: {
            id: ++announcementSeq,
            kind: "tiebreaker",
            round,
            contenderIds: resolution.contenderIds,
            eliminatedIds: resolution.eliminatedIds,
          },
          log: log(
            state,
            "",
            `Tiebreaker round ${round}: ${names(state, resolution.contenderIds)}` +
              (resolution.eliminatedIds.length ? ` - eliminated: ${names(state, resolution.eliminatedIds)}` : ""),
            "info",
          ),
        };
        return drawTurn(withEliminations);
      }
      return drawTurn({ ...state, activeTeamIndex: resolution.nextTeamIndex, turn: null });
    }

    case "END_GAME": {
      if (state.phase !== "listening" && state.phase !== "locked" && state.phase !== "revealed") return state;
      // Only cards already fixed count: a card still being placed or mid-reveal is simply dropped.
      return {
        ...state,
        phase: "finished",
        turn: null,
        endedEarly: true,
        log: log(state, "", "The game was ended early - final standings.", "info"),
      };
    }

    case "NEW_GAME":
      return {
        ...state,
        phase: "setup",
        stage: "normal",
        teams: [],
        deck: [],
        discard: [],
        turn: null,
        winnerTeamId: undefined,
        endedEarly: undefined,
        tiebreakerRound: 0,
        announcement: null,
        log: [],
      };

    case "UPDATE_TEAM": {
      const team = state.teams.find((t) => t.id === action.teamId);
      if (!team) return state;
      const updated: Team = {
        ...team,
        name: action.name !== undefined ? action.name.trim() || team.name : team.name,
        color: action.color ?? team.color,
      };
      return { ...state, teams: replaceTeam(state.teams, updated) };
    }

    case "PATCH_SONG": {
      const patch = (s: Song): Song =>
        s.trackId !== action.trackId
          ? s
          : {
              ...s,
              ...(action.year !== undefined ? { year: action.year, yearSource: "manual", yearConfidence: "high" } : {}),
              ...(action.startMs !== undefined ? { startMs: action.startMs, startSource: "manual" } : {}),
            };
      return {
        ...state,
        songs: state.songs.map(patch),
        deck: state.deck.map(patch),
        turn: state.turn && state.phase === "listening" ? { ...state.turn, song: patch(state.turn.song) } : state.turn,
      };
    }

    default:
      return state;
  }
}
