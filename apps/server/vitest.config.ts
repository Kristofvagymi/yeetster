import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Tests must not depend on the developer's .env; dotenv never overrides values that are already set.
export default defineConfig({
  test: {
    env: {
      SPOTIFY_CLIENT_ID: "test-client",
      SPOTIFY_CLIENT_SECRET: "test-secret",
      ANTHROPIC_API_KEY: "test-key",
      DATA_DIR: path.join(os.tmpdir(), "yeetster-test-data"),
    },
  },
});
