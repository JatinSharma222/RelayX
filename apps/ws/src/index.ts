import { WebSocketGateway } from "./gateway/websocket-gateway";
import { connectRedis, disconnectRedis } from "./lib/redis";

const PORT = Number(process.env.WS_PORT ?? 8080);

// Hard upper bound for graceful shutdown; after this we exit regardless.
const FORCE_EXIT_MS = 5_000;

async function main() {
  // Connect Redis before starting the WebSocket server
  await connectRedis();

  console.log("Redis connected successfully");

  const gateway = await WebSocketGateway.create(PORT);

  let shuttingDown = false;

  async function shutdown(signal: NodeJS.Signals) {
    // A second Ctrl+C means "stop now".
    if (shuttingDown) {
      console.log(`${signal} received again — forcing exit`);
      process.exit(1);
    }

    shuttingDown = true;
    console.log(`${signal} received — shutting down`);

    // Installing a signal handler disables the default exit behaviour, so
    // we must always exit explicitly — otherwise open handles (Redis,
    // sockets) keep the process alive and it holds the port as an orphan.
    setTimeout(() => {
      console.error("Graceful shutdown timed out — forcing exit");
      process.exit(1);
    }, FORCE_EXIT_MS).unref();

    let exitCode = 0;

    try {
      await gateway.shutdown();
      console.log("WebSocket Gateway shutdown complete");
    } catch (error) {
      console.error("WebSocket Gateway shutdown error:", error);
      exitCode = 1;
    }

    try {
      await disconnectRedis();
      console.log("Redis connections closed");
    } catch (error) {
      console.error("Redis shutdown error:", error);
      exitCode = 1;
    }

    process.exit(exitCode);
  }

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch(async (error) => {
  console.error("Application startup failed:", error);

  try {
    await disconnectRedis();
  } catch (cleanupError) {
    console.error("Redis cleanup failed:", cleanupError);
  }

  process.exit(1);
});
