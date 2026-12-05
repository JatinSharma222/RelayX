import path from "node:path";
import { createLogger, defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const SERVER_PORT = process.env.SERVER_PORT ?? "3000";
const WS_PORT = process.env.WS_PORT ?? "8080";

// Browsers drop WebSocket TCP connections abruptly on reload / tab close, which
// Vite's proxy reports as "ws proxy error: ECONNRESET". That's expected and the
// client reconnects, so don't log it as an error. Other proxy errors (e.g. the
// gateway being down: ECONNREFUSED) are still shown.
const logger = createLogger();
const logError = logger.error.bind(logger);
logger.error = (message, options) => {
  const code = (options?.error as NodeJS.ErrnoException | undefined)?.code;
  if (message.includes("ws proxy") && (code === "ECONNRESET" || code === "EPIPE")) return;
  logError(message, options);
};

// Everything is served from one origin in dev so the httpOnly auth cookie
// reaches both the HTTP API and the WebSocket upgrade. Production needs the
// same layout behind a reverse proxy (/api → server, /ws → gateway).
export default defineConfig({
  customLogger: logger,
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
