import type { Song } from "@yeetster/shared";

export interface TeamDraft {
  name: string;
  color: string;
}

export interface Team extends TeamDraft {
  id: string;
  /** Always sorted by year, oldest first. */
  timeline: Song[];
  /** The face-up card this team started with. */
  startTrackId: string;
  /** Knocked out at the end of the final round / a tiebreaker round; takes no more turns. */
  eliminated: boolean;
  /** Remaining rerolls this game; null = unlimited. */
  rerollsLeft: number | null;
}

export interface GameConfig {
  targetCards: number;
  /** null = unlimited. */
  rerollsPerTeam: number | null;
  /** "Next team" fades into the next team's song instead of stopping the music. */
  autoplayNext: boolean;
}

export type TurnResult = "correct" | "wrong";

export interface Turn {
  teamId: string;
  song: Song;
  /** Gap index in the team's timeline where the mystery card sits (0 = before the first card). */
  slotIndex: number | null;
  result?: TurnResult;
  /** Lowest gap index that would have been correct - shown after a wrong placement. */
  correctSlotIndex?: number;
}

export type Phase = "setup" | "listening" | "locked" | "revealed" | "finished";

/**
 * normal      - nobody has reached the target yet
 * lastRound   - someone reached the target; the round is played to the end so every team had equal turns
 * tiebreaker  - two or more teams tied at the top; sudden-death rounds until one team leads
 */
export type Stage = "normal" | "lastRound" | "tiebreaker";

export interface LogEntry {
  id: number;
  teamName: string;
  text: string;
  kind: "correct" | "wrong" | "reroll" | "info";
}

/** A one-shot event for the UI to animate (the overlay auto-dismisses). `id` changes on every new event. */
export interface Announcement {
  id: number;
  kind: "tiebreaker";
  round: number;
  contenderIds: string[];
  eliminatedIds: string[];
}

export interface GameState {
  phase: Phase;
  stage: Stage;
  config: GameConfig;
  teams: Team[];
  activeTeamIndex: number;
  deck: Song[];
  discard: Song[];
  turn: Turn | null;
  winnerTeamId?: string;
  /** The host pressed "End game": finished with the standings as they were, no winner. */
  endedEarly?: boolean;
  /** Which tiebreaker round is being played (0 = none yet). */
  tiebreakerRound: number;
  announcement: Announcement | null;
  log: LogEntry[];
  /** The full song pool the game was started from, kept so "play again" can reshuffle it. */
  songs: Song[];
  /** Teams from the last game, used to pre-fill the setup screen. */
  lastTeams: TeamDraft[];
}
