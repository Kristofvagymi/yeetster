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
