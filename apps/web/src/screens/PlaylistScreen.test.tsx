// @vitest-environment jsdom
import type { LibraryDeck, Song } from "@yeetster/shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { PlaylistScreen } from "./PlaylistScreen";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, api: { ...actual.api, getLibraryDeck: vi.fn() } };
});

const getLibraryDeck = vi.mocked(api.getLibraryDeck);

function song(id: string): Song {
  return {
    trackId: id,
    uri: `spotify:track:${id}`,
    title: `Song ${id}`,
    artists: ["Artist"],
    album: "Album",
    albumType: "album",
    spotifyReleaseDate: "1999",
    spotifyReleaseYear: 1999,
    durationMs: 200_000,
    year: 1999,
    yearSource: "claude",
    yearConfidence: "high",
    startMs: 30_000,
    startSource: "claude",
    notes: "",
  };
}

function renderScreen() {
  const onYeetboxReady = vi.fn();
  render(<PlaylistScreen initialPlaylist={null} onReady={vi.fn()} onYeetboxReady={onYeetboxReady} />);
  return { onYeetboxReady, playButton: () => screen.getByRole("button", { name: /play yeetbox/i }) as HTMLButtonElement };
}

describe("Yeetbox on the pick screen", () => {
  afterEach(() => {
    cleanup();
    getLibraryDeck.mockReset();
  });

  it("shows the library size and starts with a freshly loaded deck", async () => {
    const shown: LibraryDeck = { songs: [song("a"), song("b")], unverified: 3 };
    const fresh: LibraryDeck = { songs: [song("a"), song("b"), song("c")], unverified: 2 };
    getLibraryDeck.mockResolvedValueOnce(shown).mockResolvedValueOnce(fresh);
    const { onYeetboxReady, playButton } = renderScreen();

    expect(await screen.findByText("2 songs")).toBeTruthy();
    expect(screen.getByText("3 with unverified years left out")).toBeTruthy();

    fireEvent.click(playButton());
    await waitFor(() => expect(onYeetboxReady).toHaveBeenCalledWith(fresh));
  });

  it("cannot start from an empty library", async () => {
    getLibraryDeck.mockResolvedValue({ songs: [], unverified: 0 });
    const { onYeetboxReady, playButton } = renderScreen();

    expect(await screen.findByText(/library is empty/i)).toBeTruthy();
    expect(playButton().disabled).toBe(true);
    fireEvent.click(playButton());
    expect(onYeetboxReady).not.toHaveBeenCalled();
  });

  it("explains when every library song is unverified", async () => {
    getLibraryDeck.mockResolvedValue({ songs: [], unverified: 4 });
    const { playButton } = renderScreen();

    expect(await screen.findByText(/every song in the library has an unverified year/i)).toBeTruthy();
    expect(playButton().disabled).toBe(true);
  });
});
