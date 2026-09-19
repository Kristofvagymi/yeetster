import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";

export interface StoredTokens {
  accessToken: string;
  expiresAt: number; // epoch ms
  refreshToken: string;
  scope: string;
  profile?: { displayName: string; product: string };
}

const file = path.join(config.DATA_DIR, "spotify-token.json");
let tokens: StoredTokens | null = null;

function load(): void {
  try {
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw) as StoredTokens;
    if (parsed && typeof parsed.refreshToken === "string") tokens = parsed;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      console.warn(`Could not read ${file}:`, (err as Error).message);
    }
  }
}

function persist(): void {
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  if (!tokens) {
    fs.rmSync(file, { force: true });
    return;
  }
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(tokens, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

load();

export const tokenStore = {
  get(): StoredTokens | null {
    return tokens;
  },
  set(next: StoredTokens): void {
    tokens = next;
    persist();
  },
  update(patch: Partial<StoredTokens>): void {
    if (!tokens) return;
    tokens = { ...tokens, ...patch };
    persist();
  },
  clear(): void {
    tokens = null;
    persist();
  },
};
