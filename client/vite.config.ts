import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Names the version in monitoring: the day of the build and the commit. */
function release(): string {
  if (process.env.RELEASE) return process.env.RELEASE;
  const day = new Date().toISOString().slice(0, 10);
  try { return `${day}-${execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()}`; } catch { return day; }
}

export default defineConfig({
  define: { __RELEASE__: JSON.stringify(release()) },
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/api": "http://localhost:8787",
    },
  },
  build: {
    outDir: "dist",
  },
});
