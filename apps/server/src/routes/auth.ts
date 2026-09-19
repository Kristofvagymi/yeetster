import { Router } from "express";
import type { AccessTokenResponse } from "@yeetster/shared";
import { config } from "../config.js";
import { ApiError } from "../lib/errors.js";
import { buildAuthorizeUrl, getAccessToken, getAuthStatus, getExpiresAt, handleCallback, logout } from "../spotify/auth.js";

export const authRouter = Router();

authRouter.get("/login", (_req, res) => {
  res.redirect(buildAuthorizeUrl());
});

authRouter.get("/callback", async (req, res) => {
  const { code, state, error } = req.query as Record<string, string | undefined>;
  const back = new URL(config.WEB_ORIGIN);
  try {
    if (error) throw new ApiError(400, "INVALID_INPUT", `Spotify login failed: ${error}`);
    if (!code || !state) throw new ApiError(400, "INVALID_INPUT", "Missing code or state in Spotify callback.");
    await handleCallback(code, state);
    back.searchParams.set("auth", "ok");
  } catch (err) {
    back.searchParams.set("auth", "error");
    back.searchParams.set("message", err instanceof Error ? err.message : String(err));
  }
  res.redirect(back.toString());
});

authRouter.get("/status", async (_req, res) => {
  res.json(await getAuthStatus());
});

authRouter.get("/token", async (_req, res) => {
  const accessToken = await getAccessToken();
  const body: AccessTokenResponse = { accessToken, expiresAt: getExpiresAt() };
  res.json(body);
});

authRouter.post("/logout", (_req, res) => {
  logout();
  res.status(204).end();
});
