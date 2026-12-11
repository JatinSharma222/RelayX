import "dotenv/config";
import app from "./app";
import { connectRedis } from "./lib/redis";
import { logger } from "./observability";

const PORT = Number(process.env.SERVER_PORT ?? 3000);

connectRedis();

const server = app.listen(PORT, () => {
  logger.info({ port: PORT }, "HTTP server listening");
});
