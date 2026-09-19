import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:8888", changeOrigin: false },
    },
  },
  preview: { host: "127.0.0.1", port: 5173 },
  build: { outDir: "dist", emptyOutDir: true },
  test: { environment: "node" },
});
