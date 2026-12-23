import { describe, expect, it } from "vitest";
import { fadeLevel, rampVolume } from "./fade";

describe("fadeLevel", () => {
  it("runs from the start level to the end level", () => {
    expect(fadeLevel(1, 0, 0)).toBe(1);
    expect(fadeLevel(1, 0, 1)).toBe(0);
    expect(fadeLevel(0, 1, 0)).toBe(0);
    expect(fadeLevel(0, 1, 1)).toBe(1);
  });

  it("is at a quarter of the gain halfway through, so the loudness changes evenly", () => {
    expect(fadeLevel(1, 0, 0.5)).toBeCloseTo(0.25);
    expect(fadeLevel(0, 1, 0.5)).toBeCloseTo(0.25);
  });

  it("clamps progress outside 0..1", () => {
    expect(fadeLevel(0, 1, -1)).toBe(0);
    expect(fadeLevel(0, 1, 2)).toBe(1);
  });
});

describe("rampVolume", () => {
  const noWait = async () => undefined;

  it("steps monotonically to the end level, scaled by the user's volume", async () => {
    const levels: number[] = [];
    const done = await rampVolume({
      from: 0,
      to: 1,
      ms: 500,
      baseVolume: () => 0.8,
      stillCurrent: () => true,
      setVolume: async (v) => void levels.push(v),
      wait: noWait,
    });
    expect(done).toBe(true);
    expect(levels).toHaveLength(10);
    expect(levels.at(-1)).toBeCloseTo(0.8);
    expect(levels.every((v, i) => i === 0 || v > levels[i - 1])).toBe(true);
  });

  it("stops without touching the volume again once something else takes over", async () => {
    const levels: number[] = [];
    let current = true;
    const done = await rampVolume({
      from: 1,
      to: 0,
      ms: 500,
      baseVolume: () => 1,
      stillCurrent: () => current,
      setVolume: async (v) => {
        levels.push(v);
        if (levels.length === 3) current = false;
      },
      wait: noWait,
    });
    expect(done).toBe(false);
    expect(levels).toHaveLength(3);
  });

  it("follows the volume slider when it moves mid-fade", async () => {
    const levels: number[] = [];
    let base = 1;
    await rampVolume({
      from: 1,
      to: 1,
      ms: 100,
      baseVolume: () => base,
      stillCurrent: () => true,
      setVolume: async (v) => {
        levels.push(v);
        base = 0.5;
      },
      wait: noWait,
    });
    expect(levels).toEqual([1, 0.5]);
  });
});
