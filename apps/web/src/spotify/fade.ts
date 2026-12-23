/**
 * Volume fades for the song-to-song transition (autoplay). The Web Playback SDK is a single
 * player and a Spotify account plays one stream at a time, so two songs can never overlap:
 * the transition is "fade the old one out, start the new one silently, fade it in".
 */

export const FADE_OUT_MS = 700;
export const FADE_IN_MS = 1200;
/** How long to wait for Spotify to report the new song as playing before fading in anyway. */
export const TRACK_START_TIMEOUT_MS = 5000;
const STEP_MS = 50;

/**
 * Volume multiplier at progress `t` (0..1) of a fade from level `from` to level `to`.
 * Interpolates the square root, which keeps the change in loudness roughly even; a linear
 * gain ramp barely changes at first and then drops away at the end.
 */
export function fadeLevel(from: number, to: number, t: number): number {
  const p = Math.min(1, Math.max(0, t));
  const x = Math.sqrt(from) + (Math.sqrt(to) - Math.sqrt(from)) * p;
  return x * x;
}

export interface Ramp {
  /** Start and end level as a fraction of the user's volume. */
  from: number;
  to: number;
  ms: number;
  /** The user's volume slider; read on every step so moving it mid-fade still counts. */
  baseVolume: () => number;
  /** Turns false once a newer fade or a manual Play / Pause has taken over the volume. */
  stillCurrent: () => boolean;
  setVolume: (volume: number) => Promise<void>;
  wait?: (ms: number) => Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Steps the volume along `fadeLevel`. Resolves false if it was cut short. */
export async function rampVolume(r: Ramp): Promise<boolean> {
  const wait = r.wait ?? sleep;
  const steps = Math.max(1, Math.round(r.ms / STEP_MS));
  for (let i = 1; i <= steps; i++) {
    await wait(r.ms / steps);
    if (!r.stillCurrent()) return false;
    await r.setVolume(r.baseVolume() * fadeLevel(r.from, r.to, i / steps));
  }
  return true;
}
