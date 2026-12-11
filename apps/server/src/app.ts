import express from "express";
import cookieParser from "cookie-parser";

import authRoutes from "./routes/auth.routes";
import userRoutes from "./routes/user.routes";
import conversationRoutes from "./routes/conversation.routes";
import { channelRoutes, serverRoutes } from "./routes/server.routes";
import readStateRoutes from "./routes/read-state.routes";
import roomRoutes from "./routes/room.routes";
import mentionRoutes from "./routes/mentions.routes";
import threadRoutes from "./routes/threads.routes";
import searchRoutes from "./routes/search.routes";
import { errorHandler } from "./middleware/error.middleware";
import { apiLimiter } from "./middleware/rate-limit.middleware";
import { requestObservability } from "./middleware/observability.middleware";
import { metricsHandler } from "@repo/observability";
import { registry } from "./observability";

const app = express();

// In production the only way in is through Caddy, so its X-Forwarded-For is
// the real client IP (used by the rate limits).
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);

app.use(requestObservability);
app.get("/metrics", metricsHandler(registry));
app.use("/api", apiLimiter);
app.use(express.json());
app.use(cookieParser());
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/conversations", conversationRoutes);
app.use("/api/servers", serverRoutes);
app.use("/api/channels", channelRoutes);
app.use("/api/reads", readStateRoutes);
app.use("/api/rooms", roomRoutes);
app.use("/api/mentions", mentionRoutes);
app.use("/api/threads", threadRoutes);
app.use("/api/search", searchRoutes);

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "relayx-server",
    timestamp: new Date().toISOString(),
  });
});

app.use(errorHandler);

export default app;
