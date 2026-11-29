import { WebSocketGateway } from "./gateway/websocket-gateway";
import { connectRedis, disconnectRedis } from "./lib/redis";

const PORT = Number(process.env.WS_PORT ?? 8080);

async function main() {
  // Connect Redis before starting the WebSocket server
  await connectRedis();

  console.log("Redis connected successfully");

  const gateway = await WebSocketGateway.create(PORT);

  let shuttingDown = false;

  async function shutdown() {
    console.log("CUSTOM SHUTDOWN HANDLER CALLED");
    console.log("SIGINT received — starting shutdown");
    if (shuttingDown) return;

    shuttingDown = true;
    console.log("Shutting down application...");

    await gateway.shutdown();
    console.log("WebSocket Gateway shutdown complete");

    try {
      await disconnectRedis();
      console.log("Redis connections closed");
    } catch (error) {
      console.error("Redis shutdown error:", error);
    }
  }

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

main().catch(async (error) => {
  console.error("Application startup failed:", error);

  try {
    await disconnectRedis();
  } catch (cleanupError) {
    console.error("Redis cleanup failed:", cleanupError);
  }

  process.exitCode = 1;
});
