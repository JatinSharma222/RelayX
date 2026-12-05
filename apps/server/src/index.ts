import "dotenv/config";
import app from "./app";
import { logger } from "./observability";

const PORT = Number(process.env.SERVER_PORT ?? 3000);

const server = app.listen(PORT, () => {
  logger.info({ port: PORT }, "HTTP server listening");
});
