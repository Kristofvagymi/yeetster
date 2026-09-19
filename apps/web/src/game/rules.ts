import type { Song } from "@yeetster/shared";
import type { Team } from "./types";

export const TEAM_COLORS = [
  "#f43f5e", // rose
  "#3b82f6", // blue
  "#22c55e", // green
  "#f59e0b", // amber
  "#a855f7", // purple
  "#06b6d4", // cyan
  "#f97316", // orange
  "#ec4899", // pink
] as const;

export const MIN_TEAMS = 1;
export const MAX_TEAMS = 8;
export const DEFAULT_TARGET_CARDS = 10;

/** Fisher-Yates shuffle; `rng` is injectable for deterministic tests. */
export function shuffle<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The placement rule: a card with `year` dropped into gap `slotIndex` is correct when the
 * left neighbour is not newer and the right neighbour is not older. Equal years are fine on either side.
 */
export function isPlacementCorrect(timeline: readonly Song[], slotIndex: number, year: number): boolean {
  if (slotIndex < 0 || slotIndex > timeline.length) return false;
  const left = timeline[slotIndex - 1];
  const right = timeline[slotIndex];
  return (!left || left.year <= year) && (!right || year <= right.year);
}

/** All gap indexes that would be correct for `year`, as an inclusive range. */
export function correctSlotRange(timeline: readonly Song[], year: number): { min: number; max: number } {
  let min = 0;
  while (min < timeline.length && timeline[min].year < year) min++;
  let max = timeline.length;
  while (max > 0 && timeline[max - 1].year > year) max--;
  return { min, max };
}

export function insertAt<T>(items: readonly T[], index: number, item: T): T[] {
  return [...items.slice(0, index), item, ...items.slice(index)];
}

export function removeAt<T>(items: readonly T[], index: number): T[] {
  return [...items.slice(0, index), ...items.slice(index + 1)];
}

/** Minimum playable songs for `teamCount` teams: one start card each plus one to play. */
export function minimumDeckSize(teamCount: number): number {
  return teamCount + 1;
}

/**
 * The largest target any team can reach if every placement is correct.
 * Each team starts with one card; the remaining `songs - teams` cards are drawn round-robin,
 * so the leading team gets ceil(draws / teams) of them: floor((songs - 1) / teams) + 1 in total.
 */
export function maxReachableTarget(songCount: number, teamCount: number): number {
  if (teamCount <= 0 || songCount < teamCount) return 0;
  return Math.floor((songCount - 1) / teamCount) + 1;
}

/**
 * Soft warning: reachable, but only with mostly right answers. Assumes roughly two thirds of
 * placements succeed, i.e. about 1.5 draws per card gained, plus one start card per team.
 */
export function isDeckTight(songCount: number, teamCount: number, targetCards: number): boolean {
  return songCount < teamCount + 1.5 * teamCount * (targetCards - 1);
}

/** Index of the next team that still plays, after `fromIndex` (wrapping). -1 when nobody is left. */
export function nextActiveIndex(teams: readonly Team[], fromIndex: number): number {
  for (let k = 1; k <= teams.length; k++) {
    const i = (fromIndex + k) % teams.length;
    if (!teams[i].eliminated) return i;
  }
  return -1;
}

export type RoundResolution =
  | { kind: "continue"; nextTeamIndex: number; roundOver: boolean }
  | { kind: "win"; winnerTeamId: string }
  | { kind: "tiebreaker"; contenderIds: string[]; eliminatedIds: string[]; nextTeamIndex: number };

/**
 * What happens once the current team presses "Next".
 *
 * In the normal stage turns simply rotate. Once somebody has reached the target (`lastRound`) or a
 * tiebreaker is running, the round is still played to its end; when it wraps, the teams with the most
 * cards continue and everyone else is eliminated. One leader -> that team wins. Several -> a sudden-death
 * tiebreaker round between them (a team that misses while another scores drops out at the next wrap).
 */
export function resolveAfterTurn(
  teams: readonly Team[],
  activeTeamIndex: number,
  stage: "normal" | "lastRound" | "tiebreaker",
): RoundResolution {
  const next = nextActiveIndex(teams, activeTeamIndex);
  const roundOver = next === -1 || next <= activeTeamIndex;
  if (!roundOver || stage === "normal") {
    return { kind: "continue", nextTeamIndex: next === -1 ? activeTeamIndex : next, roundOver };
  }

  const contenders = teams.filter((t) => !t.eliminated);
  const max = Math.max(...contenders.map((t) => t.timeline.length));
  const leaders = contenders.filter((t) => t.timeline.length === max);
  if (leaders.length === 1) return { kind: "win", winnerTeamId: leaders[0].id };

  const leaderIds = new Set(leaders.map((t) => t.id));
  return {
    kind: "tiebreaker",
    contenderIds: leaders.map((t) => t.id),
    eliminatedIds: contenders.filter((t) => !leaderIds.has(t.id)).map((t) => t.id),
    nextTeamIndex: teams.findIndex((t) => leaderIds.has(t.id)),
  };
}

export interface RankedTeam {
  team: Team;
  rank: number;
  cards: number;
}

/** Sorts teams by timeline length; ties share a rank (1, 1, 3). */
export function rankTeams(teams: readonly Team[]): RankedTeam[] {
  const sorted = [...teams].sort((a, b) => b.timeline.length - a.timeline.length);
  const out: RankedTeam[] = [];
  sorted.forEach((team, i) => {
    const cards = team.timeline.length;
    const rank = i > 0 && out[i - 1].cards === cards ? out[i - 1].rank : i + 1;
    out.push({ team, rank, cards });
  });
  return out;
}
