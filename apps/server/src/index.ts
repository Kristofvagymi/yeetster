import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { config } from "./config.js";
import { createContext } from "./context.js";
import { ApiError, notLoggedIn } from "./lib/errors.js";
import { authRouter } from "./routes/auth.js";
import { enrichRouter, playerRouter } from "./routes/misc.js";
import { playlistsRouter } from "./routes/playlists.js";
import { songsRouter } from "./routes/songs.js";
import { tokenStore } from "./spotify/tokenStore.js";

const ctx = createContext();
const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, cachedSongs: ctx.cache.size });
});

app.use("/api/auth", authRouter);

// Everything below needs a connected Spotify account.
app.use("/api", (_req, _res, next) => {
  if (!tokenStore.get()) return next(notLoggedIn());
  next();
});
app.use("/api/playlists", playlistsRouter(ctx));
app.use("/api/enrich", enrichRouter(ctx));
app.use("/api/songs", songsRouter(ctx));
app.use("/api/player", playerRouter());

app.use("/api", (_req, res) => {
  res.status(404).json(new ApiError(404, "INVALID_INPUT", "Unknown API route.").toBody());
});

// Serve the built SPA when it exists (npm run build), so `npm start` runs everything on one port.
const indexHtml = path.join(config.webDistDir, "index.html");
if (fs.existsSync(indexHtml)) {
  app.use(express.static(config.webDistDir));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) return next();
    res.sendFile(indexHtml);
  });
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) {
    res.status(err.status).json(err.toBody());
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json(new ApiError(400, "INVALID_INPUT", "Invalid request.", err.issues).toBody());
    return;
  }
  if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.parse.failed") {
    res.status(400).json(new ApiError(400, "INVALID_INPUT", "Malformed JSON body.").toBody());
    return;
  }
  console.error(err);
  const message = err instanceof Error ? err.message : "Unexpected error";
  res.status(500).json(new ApiError(500, "INTERNAL", message).toBody());
});

const server = app.listen(config.PORT, "127.0.0.1", () => {
  console.log(`Yeetster server listening on http://127.0.0.1:${config.PORT}`);
  console.log(`  song cache: ${ctx.cache.size} songs in ${path.join(config.DATA_DIR, "songs.csv")}`);
  console.log(`  spotify:    ${tokenStore.get() ? "connected" : "not connected"} (redirect ${config.SPOTIFY_REDIRECT_URI})`);
  if (fs.existsSync(indexHtml)) console.log(`  web app:    serving ${config.webDistDir}`);
  else console.log(`  web app:    run the Vite dev server (npm run dev) and open ${config.WEB_ORIGIN}`);
});

function shutdown(): void {
  ctx.cache.flush();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
