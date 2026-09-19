import { ApiError, sleep } from "../lib/errors.js";
import { getAccessToken } from "./auth.js";

const API = "https://api.spotify.com/v1";
const MAX_RATE_LIMIT_RETRIES = 3;
const MAX_RATE_LIMIT_WAIT_MS = 30_000;

export class SpotifyHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: string,
    public readonly url: string,
  ) {
    super(`Spotify ${status} for ${url}`);
    this.name = "SpotifyHttpError";
  }
}

export interface SpotifyRequest {
  method?: "GET" | "PUT" | "POST" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | undefined>;
}

/**
 * Authenticated call to the Spotify Web API.
 * - refreshes the access token and retries once on 401
 * - honours Retry-After on 429 (bounded)
 * Throws SpotifyHttpError for other non-2xx responses so callers can map them.
 */
export async function spotifyFetch<T = unknown>(path: string, req: SpotifyRequest = {}): Promise<T> {
  const url = new URL(`${API}${path}`);
  for (const [k, v] of Object.entries(req.query ?? {})) {
    if (v !== undefined) url.searchParams.set(k, String(v));
  }

  let retriedAuth = false;
  let forceRefresh = false;
  let rateLimitRetries = 0;

  for (;;) {
    const token = await getAccessToken({ force: forceRefresh });
    forceRefresh = false;
    const res = await fetch(url, {
      method: req.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(req.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
    });

    if (res.status === 401 && !retriedAuth) {
      retriedAuth = true;
      forceRefresh = true;
      continue;
    }
    if (res.status === 429 && rateLimitRetries < MAX_RATE_LIMIT_RETRIES) {
      rateLimitRetries += 1;
      const retryAfter = Number(res.headers.get("Retry-After") ?? "1");
      await sleep(Math.min(Math.max(retryAfter, 1) * 1000, MAX_RATE_LIMIT_WAIT_MS));
      continue;
    }
    if (res.status === 429) {
      throw new ApiError(429, "SPOTIFY_RATE_LIMITED", "Spotify is rate limiting requests. Try again in a minute.");
    }
    if (!res.ok) {
      throw new SpotifyHttpError(res.status, await res.text().catch(() => ""), url.toString());
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
}
