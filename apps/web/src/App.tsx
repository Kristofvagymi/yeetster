import type { AuthStatus, PlaylistSummary, Song, SongRecord } from "@yeetster/shared";
import { useCallback, useEffect, useReducer, useState } from "react";
import { ApiClientError, api, errorMessage } from "./api/client";
import { AppShell } from "./components/AppShell";
import { Toasts, useToasts } from "./components/Toasts";
import { Spinner } from "./components/ui";
import { gameReducer, initialGameState } from "./game/reducer";
import type { TeamDraft } from "./game/types";
import { BoardScreen } from "./screens/BoardScreen";
import { GameOverScreen } from "./screens/GameOverScreen";
import { LibraryScreen } from "./screens/LibraryScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { PlaylistScreen } from "./screens/PlaylistScreen";
import { TeamSetupScreen } from "./screens/TeamSetupScreen";
import { usePlayer } from "./spotify/usePlayer";

export default function App() {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [playlist, setPlaylist] = useState<PlaylistSummary | null>(null);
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
    setLibraryOpen(false);
    dispatch({ type: "NEW_GAME" });
  };

  const onPlaylistReady = (summary: PlaylistSummary, loaded: Song[]) => {
    setPlaylist(summary);
    setSongs(loaded);
    dispatch({ type: "NEW_GAME" });
    const unverified = loaded.filter((s) => s.yearSource === "spotify_fallback").length;
    notify(`${loaded.length} songs ready${unverified ? ` (${unverified} with unverified years)` : ""}.`, "success");
  };

  const startGame = (teams: TeamDraft[], targetCards: number, rerollsPerTeam: number | null) => {
    if (!songs) return;
    dispatch({ type: "START_GAME", songs, teams, targetCards, rerollsPerTeam });
  };

  const playAgain = () => {
    dispatch({
      type: "START_GAME",
      songs: game.songs,
      teams: game.lastTeams,
      targetCards: game.config.targetCards,
      rerollsPerTeam: game.config.rerollsPerTeam,
    });
  };

  const changePlaylist = () => {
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
  } else if (!songs || !playlist) {
    content = <PlaylistScreen initialPlaylist={playlist} onReady={onPlaylistReady} />;
  } else if (game.phase === "setup") {
    content = (
      <TeamSetupScreen
        playlist={playlist}
        songCount={songs.length}
        unverifiedCount={songs.filter((s) => s.yearSource === "spotify_fallback").length}
        lastTeams={game.lastTeams}
        onStart={startGame}
        onChangePlaylist={changePlaylist}
      />
    );
  } else if (game.phase === "finished") {
    content = <GameOverScreen state={game} onPlayAgain={playAgain} onChangePlaylist={changePlaylist} />;
  } else {
    content = <BoardScreen state={game} dispatch={dispatch} player={player} notify={notify} onOverrideYear={overrideYear} />;
  }

  const shellVisible = status?.loggedIn && status.isPremium;

  return (
    <>
      {shellVisible ? (
        <AppShell
          status={status}
          subtitle={playlist && !libraryOpen ? playlist.name : undefined}
          onLibrary={() => setLibraryOpen(true)}
          onLogout={() => void logout()}
          onHome={() => setLibraryOpen(false)}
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
