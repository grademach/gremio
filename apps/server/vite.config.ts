import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** One build: the Worker (src/worker.ts) and the React SPA (index.html → web/), served as its static assets. */
export default defineConfig({
  plugins: [react(), cloudflare()],
});
