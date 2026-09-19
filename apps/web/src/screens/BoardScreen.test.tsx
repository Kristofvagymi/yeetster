// @vitest-environment jsdom
import type { Song } from "@yeetster/shared";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useReducer } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gameReducer, initialGameState } from "../game/reducer";
import type { PlayerApi } from "../spotify/usePlayer";
import { BoardScreen } from "./BoardScreen";

function song(year: number, id: string): Song {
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

const fakePlayer: PlayerApi = {
  status: "ready",
  deviceId: "dev",
  fatalError: null,
  lastError: null,
  paused: true,
  positionMs: 0,
  durationMs: 0,
  currentUri: null,
  volume: 0.8,
  play: vi.fn(async () => undefined),
  pause: vi.fn(async () => undefined),
  resume: vi.fn(async () => undefined),
  seek: vi.fn(async () => undefined),
  setVolume: vi.fn(async () => undefined),
  clearError: vi.fn(),
};

function Harness({ onOverride }: { onOverride: (trackId: string, year: number) => Promise<void> }) {
  const [state, dispatch] = useReducer(
    gameReducer,
    initialGameState,
    (s) =>
      gameReducer(s, {
        type: "START_GAME",
        songs: [song(1990, "start-a"), song(2000, "start-b"), song(1995, "draw-1"), song(1980, "draw-2")],
        teams: [
          { name: "Alpha", color: "#f00" },
          { name: "Beta", color: "#0f0" },
        ],
        targetCards: 10,
        rng: () => 0.999999,
      }),
  );
  return <BoardScreen state={state} dispatch={dispatch} player={fakePlayer} notify={() => undefined} onOverrideYear={onOverride} />;
}

describe("BoardScreen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // jsdom has no layout; motion/dnd-kit tolerate zero rects.
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false }),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("walks through place -> lock -> reveal -> next team", async () => {
    const onOverride = vi.fn(async () => undefined);
    render(<Harness onOverride={onOverride} />);

    expect(screen.getByLabelText("Alpha timeline")).toBeTruthy();
    expect(screen.getAllByText("Alpha")).toHaveLength(2); // timeline header + dock
    const lock = screen.getByRole("button", { name: /lock it in/i }) as HTMLButtonElement;
    expect(lock.disabled).toBe(true);
    expect(screen.getByText("1 song left")).toBeTruthy();

    // Click the gap after the start card (1990): 1995 belongs there.
    const gaps = screen.getAllByTitle("Place the card here");
    expect(gaps).toHaveLength(2); // one start card -> two gaps
    fireEvent.click(gaps[1]);
    expect(lock.disabled).toBe(false);

    // Play button calls the player with the signature start.
    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(fakePlayer.play).toHaveBeenCalledWith("spotify:track:draw-1", 30_000);

    fireEvent.click(lock);
    expect(screen.getByText("Revealing...")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    expect(screen.getByText("Correct!")).toBeTruthy();
    expect(screen.getAllByText("Song 1995").length).toBeGreaterThanOrEqual(2); // reveal panel + card now in the timeline

    fireEvent.click(screen.getByRole("button", { name: /next team/i }));
    expect(fakePlayer.pause).toHaveBeenCalled();
    expect(screen.getAllByText("Beta")).toHaveLength(2); // Beta is now in the dock too
    expect(screen.getByText("0 songs left")).toBeTruthy();

    // Beta misplaces 1980 after 2000.
    const betaGaps = screen.getAllByTitle("Place the card here");
    fireEvent.click(betaGaps[1]);
    fireEvent.click(screen.getByRole("button", { name: /lock it in/i }));
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    expect(screen.getByText("Wrong place")).toBeTruthy();
    expect(screen.getByText("here")).toBeTruthy(); // ghost marker for the correct gap

    // Fix the year so the placement becomes right.
    fireEvent.click(screen.getByRole("button", { name: /wrong year/i }));
    const input = screen.getByRole("spinbutton") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2005" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onOverride).toHaveBeenCalledWith("draw-2", 2005);
  });
});
