import { Router } from "express";

import { authenticate } from "../middleware/auth.middleware";
import {
  createChannelHandler,
  createServerHandler,
  deleteChannelHandler,
  deleteServerHandler,
  getChannelMessages,
  getServer,
  joinServerHandler,
  leaveServerHandler,
  listMembers,
  listServers,
} from "../controllers/server.controller";

export const serverRoutes = Router();

serverRoutes.use(authenticate);
serverRoutes.get("/", listServers);
serverRoutes.post("/", createServerHandler);
serverRoutes.post("/join", joinServerHandler);
serverRoutes.get("/:serverId", getServer);
serverRoutes.delete("/:serverId", deleteServerHandler);
serverRoutes.post("/:serverId/leave", leaveServerHandler);
serverRoutes.get("/:serverId/members", listMembers);
serverRoutes.post("/:serverId/channels", createChannelHandler);
serverRoutes.delete("/:serverId/channels/:channelId", deleteChannelHandler);

export const channelRoutes = Router();

channelRoutes.use(authenticate);
channelRoutes.get("/:channelId/messages", getChannelMessages);
