import type { Song } from "@yeetster/shared";
import { correctSlotRange, insertAt, isPlacementCorrect, removeAt, shuffle } from "./rules";
import type { GameState, LogEntry, Team, TeamDraft } from "./types";

export type GameAction =
  | { type: "START_GAME"; songs: Song[]; teams: TeamDraft[]; targetCards: number; rng?: () => number }
  | { type: "MOVE_CARD"; slotIndex: number | null }
  | { type: "LOCK" }
  | { type: "REVEAL_DONE" }
  | { type: "OVERRIDE_YEAR"; year: number }
  | { type: "SKIP_SONG" }
  | { type: "NEXT_TEAM" }
  | { type: "NEW_GAME" }
  | { type: "UPDATE_TEAM"; teamId: string; name?: string; color?: string }
  /** A library edit: updates the song pool, the deck and the current unrevealed card - never placed cards. */
  | { type: "PATCH_SONG"; trackId: string; year?: number; startMs?: number };

export const initialGameState: GameState = {
  phase: "setup",
  config: { targetCards: 10 },
  teams: [],
  activeTeamIndex: 0,
  deck: [],
  discard: [],
  turn: null,
  log: [],
  songs: [],
  lastTeams: [],
};

let logSeq = 0;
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

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case "START_GAME": {
      const deck = shuffle(action.songs, action.rng);
      const teams: Team[] = action.teams.map((draft, i) => ({
        id: `team-${i + 1}-${Math.random().toString(36).slice(2, 8)}`,
        name: draft.name.trim() || `Team ${i + 1}`,
        color: draft.color,
        timeline: [],
        startTrackId: "",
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
        config: { targetCards: action.targetCards },
        teams,
        activeTeamIndex: 0,
        deck,
        discard: [],
        turn: null,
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
        const won = updated.timeline.length >= state.config.targetCards;
        return {
          ...state,
          phase: "revealed",
          teams: replaceTeam(state.teams, updated),
          winnerTeamId: won ? team.id : state.winnerTeamId,
          log: log(state, team.name, `placed ${songLabel(song)} correctly${won ? " and wins!" : ""}`, "correct"),
        };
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
      const won = nowCorrect && timeline.length >= state.config.targetCards;
      const discard = nowCorrect
        ? state.discard.filter((s) => s.trackId !== song.trackId)
        : state.discard.some((s) => s.trackId === song.trackId)
          ? state.discard
          : [...state.discard, song];

      return {
        ...state,
        teams: replaceTeam(state.teams, updated),
        discard,
        songs: state.songs.map((s) => (s.trackId === song.trackId ? { ...s, year: song.year, yearSource: "manual" } : s)),
        winnerTeamId: won ? team.id : state.winnerTeamId === team.id && !nowCorrect ? undefined : state.winnerTeamId,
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
    }

    case "SKIP_SONG": {
      if (state.phase !== "listening" || !state.turn) return state;
      const team = activeTeam(state);
      const skipped: GameState = {
        ...state,
        discard: [...state.discard, state.turn.song],
        log: log(state, team.name, `skipped a song that would not play (${songLabel(state.turn.song)})`, "skip"),
      };
      return drawTurn(skipped);
    }

    case "NEXT_TEAM": {
      if (state.phase !== "revealed") return state;
      if (state.winnerTeamId) return { ...state, phase: "finished", turn: null };
      const nextIndex = (state.activeTeamIndex + 1) % state.teams.length;
      return drawTurn({ ...state, activeTeamIndex: nextIndex, turn: null });
    }

    case "NEW_GAME":
      return { ...state, phase: "setup", teams: [], deck: [], discard: [], turn: null, winnerTeamId: undefined, log: [] };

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
