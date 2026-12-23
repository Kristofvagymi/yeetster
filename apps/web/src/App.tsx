import type { AuthStatus, LibraryDeck, PlaylistSummary, Song, SongRecord } from "@yeetster/shared";
import { useCallback, useEffect, useReducer, useState } from "react";
import { ApiClientError, api, errorMessage } from "./api/client";
import { AppShell } from "./components/AppShell";
import { Toasts, useToasts } from "./components/Toasts";
import { Spinner } from "./components/ui";
import { gameReducer, initialGameState } from "./game/reducer";
import type { GameConfig, TeamDraft } from "./game/types";
import { BoardScreen } from "./screens/BoardScreen";
import { GameOverScreen } from "./screens/GameOverScreen";
import { LibraryScreen } from "./screens/LibraryScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { PlaylistScreen } from "./screens/PlaylistScreen";
import { TeamSetupScreen } from "./screens/TeamSetupScreen";
import { YEETBOX_NAME, type SongSource, sourceName } from "./songSource";
import { usePlayer } from "./spotify/usePlayer";

export default function App() {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  /** Last loaded playlist, so the pick screen can show it again after "Change songs". */
  const [playlist, setPlaylist] = useState<PlaylistSummary | null>(null);
  const [source, setSource] = useState<SongSource | null>(null);
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [game, dispatch] = useReducer(gameReducer, initialGameState);
  const { toasts, notify, dismiss } = useToasts();

  const canPlay = status?.loggedIn === true && status.isPremium;
  const player = usePlayer(canPlay);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await api.authStatus());
    } catch (err) {
      setStatus({ loggedIn: false, isPremium: false });
      notify(`Cannot reach the Yeetster server: ${errorMessage(err)}`, "error");
    }
  }, [notify]);

  // Handle the redirect back from Spotify and load the auth status.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const auth = params.get("auth");
    if (auth === "error") notify(params.get("message") ?? "Spotify login failed.", "error");
    if (auth === "ok") notify("Spotify connected.", "success");
    if (auth) window.history.replaceState({}, "", window.location.pathname);
    void refreshStatus();
  }, [notify, refreshStatus]);

  useEffect(() => {
    if (player.fatalError) notify(player.fatalError, "error", 12000);
  }, [player.fatalError, notify]);

  const logout = async () => {
    try {
      await api.logout();
    } catch (err) {
      notify(errorMessage(err), "error");
    }
    setStatus({ loggedIn: false, isPremium: false });
    setSongs(null);
    setPlaylist(null);
    setSource(null);
    setLibraryOpen(false);
    dispatch({ type: "NEW_GAME" });
  };

  const onPlaylistReady = (summary: PlaylistSummary, loaded: Song[]) => {
    setPlaylist(summary);
    setSource({ kind: "playlist", name: summary.name });
    setSongs(loaded);
    dispatch({ type: "NEW_GAME" });
    const unverified = loaded.filter((s) => s.yearSource === "spotify_fallback").length;
    notify(`${loaded.length} songs ready${unverified ? ` (${unverified} with unverified years)` : ""}.`, "success");
  };

  const onYeetboxReady = (deck: LibraryDeck) => {
    setSource({ kind: "yeetbox" });
    setSongs(deck.songs);
    dispatch({ type: "NEW_GAME" });
    notify(
      `${YEETBOX_NAME}: ${deck.songs.length} songs in the mix${deck.unverified ? ` (${deck.unverified} with unverified years left out)` : ""}.`,
      "success",
    );
  };

  const startGame = (teams: TeamDraft[], config: GameConfig) => {
    if (!songs) return;
    dispatch({ type: "START_GAME", songs, teams, ...config });
  };

  const playAgain = () => {
    dispatch({ type: "START_GAME", songs: game.songs, teams: game.lastTeams, ...game.config });
  };

  const endGame = () => {
    void player.pause().catch(() => undefined);
    dispatch({ type: "END_GAME" });
  };

  const changeSongs = () => {
    dispatch({ type: "NEW_GAME" });
    setSongs(null);
  };

  const applySongPatch = (trackId: string, patch: { year?: number; startMs?: number }) => {
    setSongs((all) =>
      all?.map((s) =>
        s.trackId !== trackId
          ? s
          : {
              ...s,
              ...(patch.year !== undefined ? { year: patch.year, yearSource: "manual" as const, yearConfidence: "high" as const } : {}),
              ...(patch.startMs !== undefined ? { startMs: patch.startMs, startSource: "manual" as const } : {}),
            },
      ) ?? null,
    );
  };

  /** Reveal-time correction: persist first, then re-evaluate the placement locally. */
  const overrideYear = async (trackId: string, year: number) => {
    try {
      await api.overrideSong(trackId, { year });
      notify(`Year saved as ${year} for future games.`, "success");
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "SONG_NOT_FOUND") {
        notify("Year applied to this game only (the song is not in the library yet).", "info");
      } else {
        notify(`Could not save the year: ${errorMessage(err)}`, "error");
      }
    }
    dispatch({ type: "OVERRIDE_YEAR", year });
    applySongPatch(trackId, { year });
  };

  const onLibrarySongUpdated = (record: SongRecord) => {
    applySongPatch(record.trackId, { year: record.year, startMs: record.startMs });
    dispatch({ type: "PATCH_SONG", trackId: record.trackId, year: record.year, startMs: record.startMs });
  };

  let content: React.ReactNode;
  if (status === null) {
    content = (
      <div className="flex h-full items-center justify-center gap-2 py-24 text-neutral-400">
        <Spinner /> Connecting...
      </div>
    );
  } else if (!status.loggedIn || !status.isPremium) {
    content = <LoginScreen status={status} loading={false} onLogout={() => void logout()} />;
  } else if (libraryOpen) {
    content = <LibraryScreen onBack={() => setLibraryOpen(false)} onSongUpdated={onLibrarySongUpdated} notify={notify} />;
  } else if (!songs || !source) {
    content = <PlaylistScreen initialPlaylist={playlist} onReady={onPlaylistReady} onYeetboxReady={onYeetboxReady} />;
  } else if (game.phase === "setup") {
    content = (
      <TeamSetupScreen
        source={source}
        songCount={songs.length}
        unverifiedCount={songs.filter((s) => s.yearSource === "spotify_fallback").length}
        lastTeams={game.lastTeams}
        onStart={startGame}
        onChangeSongs={changeSongs}
      />
    );
  } else if (game.phase === "finished") {
    content = <GameOverScreen state={game} onPlayAgain={playAgain} onChangeSongs={changeSongs} />;
  } else {
    content = <BoardScreen state={game} dispatch={dispatch} player={player} notify={notify} onOverrideYear={overrideYear} />;
  }

  const shellVisible = status?.loggedIn && status.isPremium;
  const boardVisible = !libraryOpen && (game.phase === "listening" || game.phase === "locked" || game.phase === "revealed");

  return (
    <>
      {shellVisible ? (
        <AppShell
          status={status}
          subtitle={source && !libraryOpen ? sourceName(source) : undefined}
          onLibrary={() => setLibraryOpen(true)}
          onLogout={() => void logout()}
          onHome={() => setLibraryOpen(false)}
          onEndGame={boardVisible ? endGame : undefined}
        >
          {content}
        </AppShell>
      ) : (
        content
      )}
      <Toasts toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
