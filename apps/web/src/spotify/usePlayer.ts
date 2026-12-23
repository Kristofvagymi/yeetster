import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../api/client";
import { FADE_IN_MS, FADE_OUT_MS, TRACK_START_TIMEOUT_MS, rampVolume } from "./fade";

const SDK_URL = "https://sdk.scdn.co/spotify-player.js";

export type PlayerStatus = "idle" | "loading" | "ready" | "error";

export interface PlayerState {
  status: PlayerStatus;
  deviceId: string | null;
  /** Fatal problem (no player at all). Transient playback errors go to `lastError` instead. */
  fatalError: string | null;
  lastError: { message: string; at: number } | null;
  paused: boolean;
  positionMs: number;
  durationMs: number;
  currentUri: string | null;
  volume: number;
}

export interface PlayerApi extends PlayerState {
  play: (uri: string, positionMs: number) => Promise<void>;
  /** Fades the current song out (if one is playing), starts `uri` at `positionMs` and fades it in. */
  fadeTo: (uri: string, positionMs: number) => Promise<void>;
  /** Fades the current song out and pauses. */
  fadeOut: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
  clearError: () => void;
}

let sdkLoading: Promise<void> | null = null;
function loadSdk(): Promise<void> {
  if (window.Spotify) return Promise.resolve();
  sdkLoading ??= new Promise<void>((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve();
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onerror = () => reject(new Error("Could not load the Spotify player script (offline? blocked?)"));
    document.head.appendChild(script);
  });
  return sdkLoading;
}

/** Spotify may relink a track to a regional equivalent; `linked_from` carries the URI we actually asked for. */
function requestedUri(track: Spotify.Track | undefined | null): string | null {
  if (!track) return null;
  return track.linked_from?.uri ?? track.uri;
}

const initialState: PlayerState = {
  status: "idle",
  deviceId: null,
  fatalError: null,
  lastError: null,
  paused: true,
  positionMs: 0,
  durationMs: 0,
  currentUri: null,
  volume: 0.8,
};

/**
 * Wraps the Spotify Web Playback SDK. Creates the in-browser player when `enabled`,
 * exposes its state, and starts tracks through the server (`PUT /api/player/play`).
 */
export function usePlayer(enabled: boolean): PlayerApi {
  const [state, setState] = useState<PlayerState>(initialState);
  const playerRef = useRef<Spotify.Player | null>(null);
  const activatedRef = useRef(false);
  // Position is only reported on state changes; extrapolate between them for the progress bar.
  const clockRef = useRef<{ position: number; at: number; paused: boolean }>({ position: 0, at: 0, paused: true });
  /** The volume slider's value. A fade scales the real player volume relative to it and never changes it. */
  const volumeRef = useRef(initialState.volume);
  /** Bumped by every fade and every manual Play / Pause / Resume; a running fade stops once it no longer matches. */
  const fadeGenRef = useRef(0);
  /** True while a fade holds the player volume below the slider value. */
  const fadedRef = useRef(false);
  /** One-off listeners for `player_state_changed` (used to wait until a new song is audible). */
  const stateWaitersRef = useRef(new Set<(ps: Spotify.PlaybackState) => void>());

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setState((s) => ({ ...s, status: "loading", fatalError: null }));

    loadSdk()
      .then(() => {
        if (cancelled) return;
        const player = new window.Spotify.Player({
          name: "Yeetster",
          volume: initialState.volume,
          getOAuthToken: (cb) => {
            api
              .authToken()
              .then((t) => cb(t.accessToken))
              .catch((err) => setState((s) => ({ ...s, lastError: { message: errorMessage(err), at: Date.now() } })));
          },
        });
        playerRef.current = player;

        player.addListener("ready", ({ device_id }) => {
          setState((s) => ({ ...s, status: "ready", deviceId: device_id, fatalError: null }));
        });
        player.addListener("not_ready", () => {
          setState((s) => ({ ...s, status: "loading", deviceId: null }));
        });
        player.addListener("player_state_changed", (ps) => {
          if (!ps) return;
          for (const waiter of [...stateWaitersRef.current]) waiter(ps);
          clockRef.current = { position: ps.position, at: Date.now(), paused: ps.paused };
          setState((s) => ({
            ...s,
            paused: ps.paused,
            positionMs: ps.position,
            durationMs: ps.duration,
            currentUri: requestedUri(ps.track_window?.current_track),
          }));
        });
        const fatal = (prefix: string) => (err: Spotify.Error) =>
          setState((s) => ({ ...s, status: "error", fatalError: `${prefix}: ${err.message}` }));
        player.addListener(
          "initialization_error",
          fatal("This browser cannot run the Spotify player (it needs Widevine DRM - use Chrome, Edge or Firefox)"),
        );
        player.addListener("authentication_error", fatal("Spotify rejected the player login"));
        player.addListener("account_error", fatal("Spotify Premium is required for playback"));
        player.addListener("playback_error", (err) =>
          setState((s) => ({ ...s, lastError: { message: `Playback error: ${err.message}`, at: Date.now() } })),
        );

        return player.connect();
      })
      .then((connected) => {
        if (connected === false && !cancelled) {
          setState((s) => ({ ...s, status: "error", fatalError: "The Spotify player could not connect." }));
        }
      })
      .catch((err) => {
        if (!cancelled) setState((s) => ({ ...s, status: "error", fatalError: errorMessage(err) }));
      });

    return () => {
      cancelled = true;
      fadeGenRef.current++;
      fadedRef.current = false;
      volumeRef.current = initialState.volume;
      playerRef.current?.disconnect();
      playerRef.current = null;
      setState(initialState);
    };
  }, [enabled]);

  // Progress-bar clock.
  useEffect(() => {
    if (state.status !== "ready") return;
    const id = window.setInterval(() => {
      const c = clockRef.current;
      if (c.paused) return;
      setState((s) => ({ ...s, positionMs: Math.min(c.position + (Date.now() - c.at), s.durationMs || Infinity) }));
    }, 500);
    return () => window.clearInterval(id);
  }, [state.status]);

  const activate = useCallback(async () => {
    if (activatedRef.current || !playerRef.current) return;
    activatedRef.current = true;
    try {
      await playerRef.current.activateElement();
    } catch {
      // Not fatal - some browsers do not need it.
    }
  }, []);

  /** Starts `uri` at `positionMs` on this device. Leaves the volume alone. */
  const startTrack = useCallback(
    async (uri: string, positionMs: number) => {
      const player = playerRef.current;
      if (!player || !state.deviceId) throw new Error("The Spotify player is not ready yet.");
      await activate();
      const current = await player.getCurrentState();
      if (current && requestedUri(current.track_window?.current_track) === uri) {
        // Same track already loaded: seeking locally is instant and needs no Web API call.
        await player.seek(positionMs);
        if (current.paused) await player.resume();
        return;
      }
      await api.play({ deviceId: state.deviceId, uri, positionMs });
    },
    [state.deviceId, activate],
  );

  // --- Fades. Each fade takes a new generation; whoever bumps the generation owns the volume from then on.

  const beginFade = useCallback(() => {
    fadedRef.current = true;
    return ++fadeGenRef.current;
  }, []);

  /** Stops a running fade. Returns whether one was holding the volume down, so the caller can restore it at the right moment. */
  const cancelFade = useCallback(() => {
    fadeGenRef.current++;
    return fadedRef.current;
  }, []);

  const restoreVolume = useCallback(async () => {
    fadedRef.current = false;
    await playerRef.current?.setVolume(volumeRef.current).catch(() => undefined);
  }, []);

  const ramp = useCallback(
    (gen: number, from: number, to: number, ms: number) =>
      rampVolume({
        from,
        to,
        ms,
        baseVolume: () => volumeRef.current,
        stillCurrent: () => fadeGenRef.current === gen && playerRef.current !== null,
        setVolume: async (v) => {
          await playerRef.current?.setVolume(v).catch(() => undefined);
        },
      }),
    [],
  );

  /**
   * Resolves once the SDK reports `uri` playing and loaded - the Web API answers `play` before the
   * audio is there, and fading in too early would make the song start loud. Gives up after a timeout.
   */
  const waitUntilAudible = useCallback(
    (uri: string) =>
      new Promise<void>((resolve) => {
        const waiters = stateWaitersRef.current;
        const finish = () => {
          window.clearTimeout(timer);
          waiters.delete(check);
          resolve();
        };
        const check = (ps: Spotify.PlaybackState) => {
          if (!ps.paused && !ps.loading && requestedUri(ps.track_window?.current_track) === uri) finish();
        };
        const timer = window.setTimeout(finish, TRACK_START_TIMEOUT_MS);
        waiters.add(check);
      }),
    [],
  );

  const fadeTo = useCallback(
    async (uri: string, positionMs: number) => {
      const player = playerRef.current;
      if (!player || !state.deviceId) throw new Error("The Spotify player is not ready yet.");
      void activate(); // now, while the click that led here still counts as a user gesture
      const gen = beginFade();
      const isCurrent = () => fadeGenRef.current === gen;
      try {
        const now = await player.getCurrentState();
        if (now && !now.paused) {
          if (!(await ramp(gen, 1, 0, FADE_OUT_MS))) return;
        } else {
          await player.setVolume(0);
        }
        if (!isCurrent()) return;
        const audible = waitUntilAudible(uri); // listen before asking, so the state event cannot slip past
        await startTrack(uri, positionMs);
        await audible;
        if (isCurrent()) await ramp(gen, 0, 1, FADE_IN_MS);
      } catch (err) {
        // The old song is still running at volume 0; stop it before the volume comes back.
        if (isCurrent()) await player.pause().catch(() => undefined);
        throw err;
      } finally {
        if (isCurrent()) await restoreVolume();
      }
    },
    [state.deviceId, activate, beginFade, ramp, waitUntilAudible, startTrack, restoreVolume],
  );

  const fadeOut = useCallback(async () => {
    const player = playerRef.current;
    if (!player) return;
    const gen = beginFade();
    const isCurrent = () => fadeGenRef.current === gen;
    try {
      const now = await player.getCurrentState();
      if (now && !now.paused && !(await ramp(gen, 1, 0, FADE_OUT_MS))) return;
      if (isCurrent()) await player.pause();
    } finally {
      if (isCurrent()) await restoreVolume();
    }
  }, [beginFade, ramp, restoreVolume]);

  // --- Manual controls. Each one cancels a running fade.

  const play = useCallback(
    async (uri: string, positionMs: number) => {
      const wasFading = cancelFade();
      try {
        await startTrack(uri, positionMs);
      } finally {
        // Only after the switch, so the old song does not jump back to full volume first.
        if (wasFading) await restoreVolume();
      }
    },
    [cancelFade, startTrack, restoreVolume],
  );
  const pause = useCallback(async () => {
    const wasFading = cancelFade();
    try {
      await playerRef.current?.pause();
    } finally {
      if (wasFading) await restoreVolume();
    }
  }, [cancelFade, restoreVolume]);
  const resume = useCallback(async () => {
    if (cancelFade()) await restoreVolume();
    await activate();
    await playerRef.current?.resume();
  }, [activate, cancelFade, restoreVolume]);
  const seek = useCallback(async (positionMs: number) => {
    await playerRef.current?.seek(Math.max(0, positionMs));
  }, []);
  const setVolume = useCallback(async (volume: number) => {
    const v = Math.min(1, Math.max(0, volume));
    volumeRef.current = v;
    setState((s) => ({ ...s, volume: v }));
    // Mid-fade, the next fade step picks the new value up, scaled to where the fade is.
    if (!fadedRef.current) await playerRef.current?.setVolume(v);
  }, []);
  const clearError = useCallback(() => setState((s) => ({ ...s, lastError: null })), []);

  return { ...state, play, fadeTo, fadeOut, pause, resume, seek, setVolume, clearError };
}
