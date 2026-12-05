import { WebSocketGateway } from "./gateway/websocket-gateway";
import { connectRedis, disconnectRedis } from "./lib/redis";
import { logger, startMetricsServer } from "./observability";

const PORT = Number(process.env.WS_PORT ?? 8080);
const METRICS_PORT = Number(process.env.WS_METRICS_PORT ?? 9091);

// Hard upper bound for graceful shutdown; after this we exit regardless.
const FORCE_EXIT_MS = 5_000;

/** Flush buffered log lines, then exit. */
function exit(code: number): never {
  logger.flush();
  process.exit(code);
}

async function main() {
  // Connect Redis before starting the WebSocket server
  await connectRedis();
  logger.info("Redis connected");

  const metricsServer = startMetricsServer(METRICS_PORT);
  const gateway = await WebSocketGateway.create(PORT);

  let shuttingDown = false;

  async function shutdown(signal: NodeJS.Signals) {
    // A second Ctrl+C means "stop now".
    if (shuttingDown) {
      logger.warn({ signal }, "signal received again — forcing exit");
      exit(1);
    }

    shuttingDown = true;
    logger.info({ signal }, "shutting down");

    // Installing a signal handler disables the default exit behaviour, so
    // we must always exit explicitly — otherwise open handles (Redis,
    // sockets) keep the process alive and it holds the port as an orphan.
    setTimeout(() => {
      logger.error("graceful shutdown timed out — forcing exit");
      exit(1);
    }, FORCE_EXIT_MS).unref();

    let exitCode = 0;

    metricsServer.close();

    try {
      await gateway.shutdown();
      logger.info("gateway shutdown complete");
    } catch (error) {
      logger.error({ err: error }, "gateway shutdown error");
      exitCode = 1;
    }

    try {
      await disconnectRedis();
      logger.info("Redis connections closed");
    } catch (error) {
      logger.error({ err: error }, "Redis shutdown error");
      exitCode = 1;
    }

    exit(exitCode);
  }

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch(async (error) => {
  logger.fatal({ err: error }, "startup failed");

  try {
    await disconnectRedis();
  } catch (cleanupError) {
    logger.error({ err: cleanupError }, "Redis cleanup failed");
  }

  exit(1);
});
