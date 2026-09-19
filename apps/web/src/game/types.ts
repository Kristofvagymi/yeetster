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
}

export interface GameConfig {
  targetCards: number;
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

export interface LogEntry {
  id: number;
  teamName: string;
  text: string;
  kind: "correct" | "wrong" | "skip" | "info";
}

export interface GameState {
  phase: Phase;
  config: GameConfig;
  teams: Team[];
  activeTeamIndex: number;
  deck: Song[];
  discard: Song[];
  turn: Turn | null;
  winnerTeamId?: string;
  log: LogEntry[];
  /** The full song pool the game was started from, kept so "play again" can reshuffle it. */
  songs: Song[];
  /** Teams from the last game, used to pre-fill the setup screen. */
  lastTeams: TeamDraft[];
}
