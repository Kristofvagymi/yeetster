import type { PlayRequest } from "@yeetster/shared";
import { ApiError, sleep } from "../lib/errors.js";
import { SpotifyHttpError, spotifyFetch } from "./client.js";

/**
 * Starts a track on the given Spotify Connect device (the Web Playback SDK player).
 * The first call right after the SDK reports `ready` can 404 with "Device not found";
 * retry once after a short pause before giving up.
 */
export async function playTrack(req: PlayRequest): Promise<void> {
  const positionMs = Math.max(0, Math.floor(req.positionMs));
  for (let attempt = 0; ; attempt++) {
    try {
      await spotifyFetch<void>("/me/player/play", {
        method: "PUT",
        query: { device_id: req.deviceId },
        body: { uris: [req.uri], position_ms: positionMs },
      });
      return;
    } catch (err) {
      if (err instanceof SpotifyHttpError) {
        if (err.status === 404 && attempt === 0) {
          await sleep(600);
          continue;
        }
        if (err.status === 403) {
          throw new ApiError(403, "NOT_PREMIUM", "Spotify refused playback - a Premium account is required.", err.body);
        }
        if (err.status === 404) {
          throw new ApiError(
            404,
            "PLAYBACK_ERROR",
            "Spotify cannot find the browser player. Reload the page to reconnect the player.",
            err.body,
          );
        }
        throw new ApiError(502, "PLAYBACK_ERROR", `Spotify returned ${err.status} when starting playback.`, err.body);
      }
      throw err;
    }
  }
}
