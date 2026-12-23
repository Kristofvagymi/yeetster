// @vitest-environment jsdom
import type { Song } from "@yeetster/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { useReducer } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gameReducer, initialGameState } from "../game/reducer";
import type { PlayerApi } from "../spotify/usePlayer";
import { TiebreakerOverlay } from "../components/TiebreakerOverlay";
import type { Team } from "../game/types";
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
  fadeTo: vi.fn(async () => undefined),
  fadeOut: vi.fn(async () => undefined),
  pause: vi.fn(async () => undefined),
  resume: vi.fn(async () => undefined),
  seek: vi.fn(async () => undefined),
  setVolume: vi.fn(async () => undefined),
  clearError: vi.fn(),
};

function Harness({
  onOverride = async () => undefined,
  autoplayNext,
}: {
  onOverride?: (trackId: string, year: number) => Promise<void>;
  autoplayNext?: boolean;
}) {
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
        autoplayNext,
        rng: () => 0.999999,
      }),
  );
  return <BoardScreen state={state} dispatch={dispatch} player={fakePlayer} notify={() => undefined} onOverrideYear={onOverride} />;
}

describe("BoardScreen", () => {
  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true; // let AnimatePresence exits complete instantly under fake timers
    vi.useFakeTimers();
    vi.clearAllMocks();
    // jsdom has no layout; motion/dnd-kit tolerate zero rects.
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false }),
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  /** Places the mystery card in a gap of the active team's timeline, locks it and waits out the flip. */
  async function placeAndReveal(gap: number) {
    fireEvent.click(screen.getAllByTitle("Place the card here")[gap]);
    fireEvent.click(screen.getByRole("button", { name: /lock it in/i }));
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
  }

  it("stops the music on Next team when autoplay is switched off", async () => {
    render(<Harness autoplayNext={false} />);
    await placeAndReveal(1); // Alpha: 1995 after 1990
    fireEvent.click(screen.getByRole("button", { name: /^next team$/i }));
    expect(fakePlayer.pause).toHaveBeenCalledTimes(1);
    expect(fakePlayer.fadeTo).not.toHaveBeenCalled();
    expect(fakePlayer.fadeOut).not.toHaveBeenCalled();
  });

  it("fades into the next team's song with autoplay on, and fades out when the game ends", async () => {
    render(<Harness autoplayNext />);
    await placeAndReveal(1); // Alpha: 1995 after 1990
    fireEvent.click(screen.getByRole("button", { name: /^next team$/i }));
    expect(fakePlayer.fadeTo).toHaveBeenCalledTimes(1);
    expect(fakePlayer.fadeTo).toHaveBeenCalledWith("spotify:track:draw-2", 30_000); // Beta's song, from its signature start
    expect(fakePlayer.pause).not.toHaveBeenCalled();

    // Moving the card around does not restart the song.
    fireEvent.click(screen.getAllByTitle("Place the card here")[1]);
    fireEvent.click(screen.getAllByTitle("Place the card here")[0]);
    expect(fakePlayer.fadeTo).toHaveBeenCalledTimes(1);

    // Beta: 1980 before 2000. The deck is empty now, so "Next" ends the game: nothing to start, the song fades out.
    fireEvent.click(screen.getByRole("button", { name: /lock it in/i }));
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    fireEvent.click(screen.getByRole("button", { name: /final standings/i }));
    expect(fakePlayer.fadeOut).toHaveBeenCalledTimes(1);
    expect(fakePlayer.fadeTo).toHaveBeenCalledTimes(1);
    expect(fakePlayer.pause).not.toHaveBeenCalled();
  });

  it("walks through place -> lock -> reveal -> next team", async () => {
    const onOverride = vi.fn(async () => undefined);
    render(<Harness onOverride={onOverride} />);

    expect(screen.getByLabelText("Alpha timeline")).toBeTruthy();
    expect(screen.getAllByText("Alpha")).toHaveLength(2); // timeline header + dock
    const lock = screen.getByRole("button", { name: /lock it in/i }) as HTMLButtonElement;
    expect(lock.disabled).toBe(true);

    // Reroll swaps the song but keeps Alpha's turn (unlimited by default -> no counter badge).
    const rerollBtn = screen.getByRole("button", { name: /reroll song/i }) as HTMLButtonElement;
    expect(rerollBtn.disabled).toBe(false);
    expect(screen.queryByText(/^d+ left$/)).toBeNull();
    fireEvent.click(rerollBtn);
    expect(fakePlayer.pause).toHaveBeenCalled();
    expect(screen.getAllByText("Alpha").length).toBeGreaterThanOrEqual(2); // still Alpha (header, dock, and now the turn log)
    expect(screen.getByText(/rerolled/)).toBeTruthy();
    expect(screen.getByText("0 songs left")).toBeTruthy(); // draw-2 is now in hand, deck empty

    // Click the gap before the start card (1990): 1980 belongs there.
    const gaps = screen.getAllByTitle("Place the card here");
    expect(gaps).toHaveLength(2); // one start card -> two gaps
    fireEvent.click(gaps[0]);
    expect(lock.disabled).toBe(false);

    // Play button calls the player with the signature start.
    fireEvent.click(screen.getByRole("button", { name: /^play$/i }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(fakePlayer.play).toHaveBeenCalledWith("spotify:track:draw-2", 30_000);

    fireEvent.click(lock);
    expect(screen.getByText("Revealing...")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    expect(screen.getByText("Correct!")).toBeTruthy();
    expect(screen.getAllByText("Song 1980").length).toBeGreaterThanOrEqual(2); // reveal panel + card now in the timeline
    expect(screen.getByText("That was the last song in the deck.")).toBeTruthy();

    // Fix the year so the placement becomes wrong (1980 placed before 1990 -> 1999 does not fit there).
    fireEvent.click(screen.getByRole("button", { name: /wrong year/i }));
    const input = screen.getByRole("spinbutton") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "1999" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(onOverride).toHaveBeenCalledWith("draw-2", 1999);
    expect(screen.getByRole("button", { name: /final standings/i })).toBeTruthy();
  });

  it("shows the tiebreaker flash for a new announcement and hides it again", async () => {
    const teams: Team[] = [
      { id: "a", name: "Alpha", color: "#f00", timeline: [], startTrackId: "", eliminated: false, rerollsLeft: null },
      { id: "b", name: "Beta", color: "#0f0", timeline: [], startTrackId: "", eliminated: true, rerollsLeft: null },
      { id: "c", name: "Gamma", color: "#00f", timeline: [], startTrackId: "", eliminated: false, rerollsLeft: null },
    ];
    render(<TiebreakerOverlay announcement={{ id: 1, kind: "tiebreaker", round: 2, contenderIds: ["a", "c"], eliminatedIds: ["b"] }} teams={teams} />);
    expect(screen.getByText("Tiebreaker")).toBeTruthy();
    expect(screen.getByText("Round 2")).toBeTruthy();
    expect(screen.getByText("Gamma")).toBeTruthy();
    expect(screen.getByText(/Eliminated: Beta/)).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByText("Round 2")).toBeNull();
  });
});
