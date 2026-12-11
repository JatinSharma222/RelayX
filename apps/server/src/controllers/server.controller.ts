import type { NextFunction, Response } from "express";

import type { AuthenticatedRequest } from "../middleware/auth.middleware";
import {
  createChannel,
  createServer,
  deleteChannel,
  deleteServer,
  getAccessibleChannel,
  getServerDetail,
  getServerMembers,
  getUserServers,
  joinServer,
  kickMember,
  leaveServer,
  resetInviteCode,
  transferOwnership,
  updateChannel,
  updateMember,
} from "../services/server.service";
import { HttpError } from "../utils/http-error";
import { MessageService } from "../../../ws/src/services/message-service.ts";

type Handler = (req: AuthenticatedRequest & { userId: string }, res: Response) => Promise<void>;

/** Requires an authenticated user and forwards errors to the error middleware. */
function handler(fn: Handler) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.userId) throw new HttpError(401, "Unauthorized");
      await fn(req as AuthenticatedRequest & { userId: string }, res);
    } catch (error) {
      next(error);
    }
  };
}

function param(value: unknown, name: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new HttpError(400, `Valid ${name} is required`);
  }
  return value;
}

export const listServers = handler(async (req, res) => {
  res.json({ success: true, data: await getUserServers(req.userId) });
});

export const createServerHandler = handler(async (req, res) => {
  const server = await createServer(req.userId, req.body);
  res.status(201).json({ success: true, data: server });
});

export const getServer = handler(async (req, res) => {
  const serverId = param(req.params.serverId, "serverId");
  res.json({ success: true, data: await getServerDetail(serverId, req.userId) });
});

export const joinServerHandler = handler(async (req, res) => {
  const result = await joinServer(req.userId, req.body);
  res.status(result.joined ? 201 : 200).json({ success: true, data: result });
});

export const leaveServerHandler = handler(async (req, res) => {
  await leaveServer(param(req.params.serverId, "serverId"), req.userId);
  res.json({ success: true });
});

export const deleteServerHandler = handler(async (req, res) => {
  await deleteServer(param(req.params.serverId, "serverId"), req.userId);
  res.json({ success: true });
});

export const deleteChannelHandler = handler(async (req, res) => {
  await deleteChannel(
    param(req.params.serverId, "serverId"),
    param(req.params.channelId, "channelId"),
    req.userId
  );
  res.json({ success: true });
});

export const listMembers = handler(async (req, res) => {
  const serverId = param(req.params.serverId, "serverId");
  res.json({ success: true, data: await getServerMembers(serverId, req.userId) });
});

export const createChannelHandler = handler(async (req, res) => {
  const serverId = param(req.params.serverId, "serverId");
  const channel = await createChannel(serverId, req.userId, req.body);
  res.status(201).json({ success: true, data: channel });
});

export const updateChannelHandler = handler(async (req, res) => {
  const channel = await updateChannel(
    param(req.params.serverId, "serverId"),
    param(req.params.channelId, "channelId"),
    req.userId,
    req.body
  );
  res.json({ success: true, data: channel });
});

export const resetInviteHandler = handler(async (req, res) => {
  res.json({ success: true, data: await resetInviteCode(param(req.params.serverId, "serverId"), req.userId) });
});

/** `?resetInvite=true` also replaces the invite code. */
export const kickMemberHandler = handler(async (req, res) => {
  await kickMember(
    param(req.params.serverId, "serverId"),
    param(req.params.userId, "userId"),
    req.userId,
    req.query.resetInvite === "true"
  );
  res.json({ success: true });
});

export const updateMemberHandler = handler(async (req, res) => {
  await updateMember(
    param(req.params.serverId, "serverId"),
    param(req.params.userId, "userId"),
    req.userId,
    req.body
  );
  res.json({ success: true });
});

export const transferOwnershipHandler = handler(async (req, res) => {
  await transferOwnership(param(req.params.serverId, "serverId"), req.userId, req.body);
  res.json({ success: true });
});

const messageService = new MessageService();

export const getChannelMessages = handler(async (req, res) => {
  const channelId = param(req.params.channelId, "channelId");

  if (!(await getAccessibleChannel(channelId, req.userId))) {
    throw new HttpError(404, "Channel not found");
  }

  const rawLimit = req.query.limit;
  const rawBefore = req.query.before;
  const limit = rawLimit === undefined ? 50 : Number(rawLimit);

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    (rawBefore !== undefined && typeof rawBefore !== "string")
  ) {
    throw new HttpError(400, "Invalid pagination parameters");
  }

  const history = await messageService.getMessageHistory({
    roomId: channelId,
    roomType: "CHANNEL",
    limit,
    before: typeof rawBefore === "string" ? rawBefore : undefined,
  });

  res.json({ success: true, data: history });
});
