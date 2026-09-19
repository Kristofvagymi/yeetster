import crypto from "node:crypto";
import type { AuthStatus } from "@yeetster/shared";
import { config } from "../config.js";
import { ApiError, notLoggedIn } from "../lib/errors.js";
import { tokenStore } from "./tokenStore.js";

const ACCOUNTS = "https://accounts.spotify.com";
const SCOPES = [
  "streaming",
  "user-read-email",
  "user-read-private",
  "user-read-playback-state",
  "user-modify-playback-state",
  "playlist-read-private",
  "playlist-read-collaborative",
].join(" ");

// Nonces for in-flight logins. A login that never completes is dropped after 10 minutes.
const pendingStates = new Map<string, number>();

function basicAuthHeader(): string {
  const creds = `${config.SPOTIFY_CLIENT_ID}:${config.SPOTIFY_CLIENT_SECRET}`;
  return `Basic ${Buffer.from(creds).toString("base64")}`;
}

export function buildAuthorizeUrl(): string {
  const state = crypto.randomBytes(16).toString("hex");
  pendingStates.set(state, Date.now());
  for (const [s, t] of pendingStates) if (Date.now() - t > 10 * 60_000) pendingStates.delete(s);

  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.SPOTIFY_CLIENT_ID,
    scope: SCOPES,
    redirect_uri: config.SPOTIFY_REDIRECT_URI,
    state,
  });
  return `${ACCOUNTS}/authorize?${params.toString()}`;
}

interface TokenResponse {
  access_token: string;
  token_type: string;
  scope: string;
  expires_in: number;
  refresh_token?: string;
}

async function postToken(body: URLSearchParams): Promise<TokenResponse> {
  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: "POST",
    headers: {
      Authorization: basicAuthHeader(),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ApiError(502, "SPOTIFY_ERROR", `Spotify token endpoint returned ${res.status}`, text);
  }
  return (await res.json()) as TokenResponse;
}

async function fetchProfile(accessToken: string): Promise<{ displayName: string; product: string }> {
  const res = await fetch("https://api.spotify.com/v1/me", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new ApiError(502, "SPOTIFY_ERROR", `Spotify /me returned ${res.status}`);
  const me = (await res.json()) as { display_name?: string; id: string; product?: string };
  return { displayName: me.display_name ?? me.id, product: me.product ?? "unknown" };
}

export async function handleCallback(code: string, state: string): Promise<void> {
  if (!pendingStates.delete(state)) {
    throw new ApiError(400, "INVALID_INPUT", "Login state mismatch - start the login again.");
  }
  const token = await postToken(
    new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: config.SPOTIFY_REDIRECT_URI,
    }),
  );
  if (!token.refresh_token) {
    throw new ApiError(502, "SPOTIFY_ERROR", "Spotify did not return a refresh token.");
  }
  const profile = await fetchProfile(token.access_token);
  tokenStore.set({
    accessToken: token.access_token,
    expiresAt: Date.now() + token.expires_in * 1000,
    refreshToken: token.refresh_token,
    scope: token.scope,
    profile,
  });
}

let refreshing: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  const current = tokenStore.get();
  if (!current) throw notLoggedIn();
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const token = await postToken(
          new URLSearchParams({
            grant_type: "refresh_token",
            refresh_token: current.refreshToken,
          }),
        );
        tokenStore.update({
          accessToken: token.access_token,
          expiresAt: Date.now() + token.expires_in * 1000,
          refreshToken: token.refresh_token ?? current.refreshToken,
          scope: token.scope ?? current.scope,
        });
        return token.access_token;
      } catch (err) {
        // A rejected refresh token means the grant was revoked; force a fresh login.
        if (err instanceof ApiError && typeof err.details === "string" && /invalid_grant/.test(err.details)) {
          tokenStore.clear();
          throw notLoggedIn();
        }
        throw err;
      } finally {
        refreshing = null;
      }
    })();
  }
  return refreshing;
}

/** Returns a valid access token, refreshing it when fewer than 60 s remain. */
export async function getAccessToken(opts: { force?: boolean } = {}): Promise<string> {
  const current = tokenStore.get();
  if (!current) throw notLoggedIn();
  if (opts.force || current.expiresAt - Date.now() < 60_000) return refreshAccessToken();
  return current.accessToken;
}

export function getExpiresAt(): number {
  return tokenStore.get()?.expiresAt ?? 0;
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const current = tokenStore.get();
  if (!current) return { loggedIn: false, isPremium: false };
  let profile = current.profile;
  if (!profile) {
    try {
      profile = await fetchProfile(await getAccessToken());
      tokenStore.update({ profile });
    } catch (err) {
      if (err instanceof ApiError && err.code === "NOT_LOGGED_IN") return { loggedIn: false, isPremium: false };
      throw err;
    }
  }
  return {
    loggedIn: true,
    displayName: profile.displayName,
    product: profile.product,
    isPremium: profile.product === "premium",
  };
}

export function logout(): void {
  tokenStore.clear();
}
