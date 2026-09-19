import type { Song } from "@yeetster/shared";
import { useState } from "react";
import type { PlayerApi } from "../spotify/usePlayer";
import { Button, Spinner } from "./ui";

/**
 * Play / pause / replay for the current mystery song. Timestamps are deliberately hidden
 * while the song is unrevealed; only a relative bar is shown.
 */
export function PlayerControls({
  player,
  song,
  disabled = false,
  onError,
}: {
  player: PlayerApi;
  song: Song | null;
  disabled?: boolean;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const loaded = song !== null && player.currentUri === song.uri;
  const playing = loaded && !player.paused;
  const ready = player.status === "ready" && song !== null && !disabled;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const onPlayPause = () =>
    run(async () => {
      if (!song) return;
      if (playing) await player.pause();
      else if (loaded) await player.resume();
      else await player.play(song.uri, song.startMs);
    });

  const onReplay = () =>
    run(async () => {
      if (song) await player.play(song.uri, song.startMs);
    });

  const progress = loaded && player.durationMs > 0 ? Math.min(1, player.positionMs / player.durationMs) : 0;

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          size="lg"
          onClick={onPlayPause}
          disabled={!ready || busy}
          className="min-w-32"
          aria-label={playing ? "Pause" : "Play"}
        >
          {busy ? <Spinner /> : playing ? <PauseIcon /> : <PlayIcon />}
          {playing ? "Pause" : loaded ? "Resume" : "Play"}
        </Button>
        <Button onClick={onReplay} disabled={!ready || busy} title="Replay from the signature start">
          <ReplayIcon /> Replay
        </Button>
        <label className="ml-auto flex items-center gap-2 text-xs text-neutral-400">
          <VolumeIcon />
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={player.volume}
            onChange={(e) => void player.setVolume(Number(e.target.value))}
            className="w-24 accent-white"
            aria-label="Volume"
          />
        </label>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden>
        <div className="h-full rounded-full bg-white/70 transition-[width] duration-500 ease-linear" style={{ width: `${progress * 100}%` }} />
      </div>
      {player.status !== "ready" && (
        <p className="text-xs text-neutral-400">
          {player.status === "loading" ? "Connecting the Spotify player..." : player.fatalError ?? "Player not available."}
        </p>
      )}
    </div>
  );
}

function PlayIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}
function PauseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
    </svg>
  );
}
function ReplayIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
    </svg>
  );
}
function VolumeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M11 5 6 9H2v6h4l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
    </svg>
  );
}
