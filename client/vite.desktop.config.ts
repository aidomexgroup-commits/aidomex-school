import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Builds the Tauri desktop interface. It loads only local assets; the online
// API is reached directly over HTTPS when the device has connectivity.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5175, strictPort: true, fs: { allow: [".."] } },
  build: {
    outDir: "dist-desktop",
    emptyOutDir: true,
    rollupOptions: { input: "desktop.html" },
  },
});
