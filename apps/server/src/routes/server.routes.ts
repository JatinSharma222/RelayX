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
  kickMemberHandler,
  leaveServerHandler,
  listMembers,
  listServers,
  resetInviteHandler,
  transferOwnershipHandler,
  updateChannelHandler,
  updateMemberHandler,
} from "../controllers/server.controller";

export const serverRoutes = Router();

serverRoutes.use(authenticate);
serverRoutes.get("/", listServers);
serverRoutes.post("/", createServerHandler);
serverRoutes.post("/join", joinServerHandler);
serverRoutes.get("/:serverId", getServer);
serverRoutes.delete("/:serverId", deleteServerHandler);
serverRoutes.post("/:serverId/leave", leaveServerHandler);
serverRoutes.post("/:serverId/transfer", transferOwnershipHandler);
serverRoutes.post("/:serverId/invite/reset", resetInviteHandler);
serverRoutes.get("/:serverId/members", listMembers);
serverRoutes.patch("/:serverId/members/:userId", updateMemberHandler);
serverRoutes.delete("/:serverId/members/:userId", kickMemberHandler);
serverRoutes.post("/:serverId/channels", createChannelHandler);
serverRoutes.patch("/:serverId/channels/:channelId", updateChannelHandler);
serverRoutes.delete("/:serverId/channels/:channelId", deleteChannelHandler);

export const channelRoutes = Router();

channelRoutes.use(authenticate);
channelRoutes.get("/:channelId/messages", getChannelMessages);
