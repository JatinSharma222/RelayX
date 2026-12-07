import path from "node:path";
import { fileURLToPath } from "node:url";
import pino, { type Logger } from "pino";
import pretty from "pino-pretty";

export type { Logger };

/** Repo-root `logs/` (gitignored); override with LOG_DIR. */
function logDirectory(): string {
  if (process.env.LOG_DIR) return path.resolve(process.env.LOG_DIR);
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "../../../logs");
}

/**
 * Structured logger for a service.
 *
 * - JSON lines to `logs/<service>.log` — tailed by Alloy and shipped to Loki.
 * - Human-readable lines to stdout for local development.
 * - In production: JSON lines to stdout only, so Docker rotates them and no
 *   log file grows on the server's disk.
 *
 * Level comes from LOG_LEVEL (default "info"). pino-pretty is used as a plain
 * stream rather than a worker-thread transport, which keeps it simple under Bun.
 */
export function createLogger(service: string): Logger {
  const level = process.env.LOG_LEVEL ?? "info";
  const options: pino.LoggerOptions = {
    level,
    base: { service },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      // `level` as a word ("info") rather than a number, for readable Loki labels.
      level: (label) => ({ level: label }),
    },
  };

  if (process.env.NODE_ENV === "production") {
    return pino(options, pino.destination({ dest: 1, sync: true }));
  }

  const file = path.join(logDirectory(), `${service}.log`);

  const streams: pino.StreamEntry[] = [
    {
      level: "trace",
      stream: pino.destination({ dest: file, mkdir: true, sync: false }),
    },
    {
      level: "trace",
      stream: pretty({
        colorize: true,
        translateTime: "SYS:HH:MM:ss.l",
        ignore: "pid,hostname,service",
        messageFormat: `[${service}] {msg}`,
        // Synchronous so lines show up immediately (and in order) under `bun --filter`.
        sync: true,
      }),
    },
  ];

  return pino(options, pino.multistream(streams));
}
