import { Router } from "express";
import { z } from "zod";
import type { AppContext } from "../context.js";
import { ApiError } from "../lib/errors.js";
import { playTrack } from "../spotify/player.js";

const PlayBody = z.object({
  deviceId: z.string().min(1),
  uri: z.string().regex(/^spotify:track:[A-Za-z0-9]{22}$/, "uri must be a spotify:track: URI"),
  positionMs: z.number().int().min(0),
});

export function enrichRouter(ctx: AppContext): Router {
  const router = Router();
  router.get("/:jobId", (req, res) => {
    const job = ctx.jobs.get(String(req.params.jobId));
    if (!job) throw new ApiError(404, "JOB_NOT_FOUND", "Unknown or expired enrichment job.");
    res.json(job);
  });
  return router;
}

export function playerRouter(): Router {
  const router = Router();
  router.put("/play", async (req, res) => {
    const body = PlayBody.parse(req.body);
    await playTrack(body);
    res.status(204).end();
  });
  return router;
}
