import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, "../../..");

dotenv.config({ path: path.join(repoRoot, ".env"), quiet: true });

const EnvSchema = z.object({
  SPOTIFY_CLIENT_ID: z.string().min(1, "SPOTIFY_CLIENT_ID is required"),
  SPOTIFY_CLIENT_SECRET: z.string().min(1, "SPOTIFY_CLIENT_SECRET is required"),
  SPOTIFY_REDIRECT_URI: z
    .string()
    .url()
    .default("http://127.0.0.1:8888/api/auth/callback"),
  ANTHROPIC_API_KEY: z.string().min(1, "ANTHROPIC_API_KEY is required"),
  PORT: z.coerce.number().int().positive().default(8888),
  WEB_ORIGIN: z.string().url().default("http://127.0.0.1:5173"),
  DATA_DIR: z.string().default(path.join(repoRoot, "data")),
  // Sonnet 5 is plenty for "what year was this recording released"; switch to claude-opus-5 if accuracy ever disappoints.
  CLAUDE_MODEL_PASS1: z.string().min(1).default("claude-sonnet-5"),
  CLAUDE_MODEL_PASS2: z.string().min(1).default("claude-sonnet-5"),
  CLAUDE_EFFORT_PASS1: z.enum(["low", "medium", "high"]).default("low"),
  CLAUDE_EFFORT_PASS2: z.enum(["low", "medium", "high"]).default("medium"),
  // Web search is billed per search and its results are the bulk of pass-2 input tokens - keep this small.
  WEB_SEARCH_MAX_USES: z.coerce.number().int().min(1).max(5).default(2),
  ENRICH_BATCH_SIZE: z.coerce.number().int().min(1).max(50).default(20),
  ENRICH_PASS1_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(3),
  ENRICH_PASS2_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  MIN_TRACK_DURATION_MS: z.coerce.number().int().min(0).default(45_000),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  console.error(`Invalid configuration (.env at ${path.join(repoRoot, ".env")}):\n${issues}`);
  process.exit(1);
}

export const config = {
  ...parsed.data,
  DATA_DIR: path.isAbsolute(parsed.data.DATA_DIR)
    ? parsed.data.DATA_DIR
    : path.resolve(repoRoot, parsed.data.DATA_DIR),
  webDistDir: path.join(repoRoot, "apps", "web", "dist"),
};

if (/localhost/i.test(config.SPOTIFY_REDIRECT_URI)) {
  console.warn(
    "SPOTIFY_REDIRECT_URI uses 'localhost'. Spotify rejects that; use http://127.0.0.1:<port>/... instead.",
  );
}
