import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const SERVER_PORT = process.env.SERVER_PORT ?? "3000";
const WS_PORT = process.env.WS_PORT ?? "8080";

// Everything is served from one origin in dev so the httpOnly auth cookie
// reaches both the HTTP API and the WebSocket upgrade. Production needs the
// same layout behind a reverse proxy (/api → server, /ws → gateway).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: `http://localhost:${SERVER_PORT}`,
        changeOrigin: true,
      },
      "/ws": {
        target: `ws://localhost:${WS_PORT}`,
        ws: true,
        rewrite: (path) => path.replace(/^\/ws/, ""),
      },
    },
  },
});
