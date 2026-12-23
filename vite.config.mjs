import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { APP_VERSION } from "./src/version.js";
import { labsModulePlugin } from './scripts/labs-vite-plugin.mjs';
import { p5OfflinePlugin } from './scripts/p5-offline-plugin.mjs';

export default defineConfig({
  build: {
    outDir: "dist/client",
    rollupOptions: { input: ["index.html", "cuts/index.html"] },
  },
  optimizeDeps: {
    include: ["react", "react-dom/client"],
  },
  server: {
    host: "127.0.0.1",
    warmup: {
      clientFiles: ["./src/main.jsx"],
    },
  },
  preview: {
    host: "127.0.0.1",
  },
  plugins: [react(), labsModulePlugin(), p5OfflinePlugin(), { name: "release-version", transformIndexHtml: html => html.replaceAll("%APP_VERSION%", APP_VERSION) }],
});
