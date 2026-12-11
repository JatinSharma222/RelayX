import type { NextFunction, Response } from "express";

import type { AuthenticatedRequest } from "../middleware/auth.middleware";
import { assertRoomAccess, RoomTypeParam, updateRoomPrefs } from "../services/room-prefs.service";
import { MessageService } from "../../../ws/src/services/message-service.ts";
import { HttpError } from "../utils/http-error";

type Handler = (req: AuthenticatedRequest & { userId: string }, res: Response) => Promise<void>;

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

function roomParams(req: AuthenticatedRequest) {
  const roomType = RoomTypeParam.safeParse(req.params.roomType);
  const roomId = req.params.roomId;
  if (!roomType.success || typeof roomId !== "string" || !roomId) throw new HttpError(400, "Invalid room");
  return { roomType: roomType.data, roomId };
}

const messageService = new MessageService();

const THREAD_PAGE_SIZE = 50;

export const listPinsHandler = handler(async (req, res) => {
  const { roomType, roomId } = roomParams(req);
  await assertRoomAccess(req.userId, roomType, roomId);
  res.json({ success: true, data: await messageService.getPinnedMessages(roomType, roomId) });
});

/** A thread: its first message and a page of replies (`?before=` a reply id for older ones). */
export const getThreadHandler = handler(async (req, res) => {
  const { roomType, roomId } = roomParams(req);
  await assertRoomAccess(req.userId, roomType, roomId);
  const { rootId } = req.params;
  if (typeof rootId !== "string" || !rootId) throw new HttpError(400, "Invalid thread");

  const thread = await messageService.getThread({
    roomType,
    roomId,
    threadRootId: rootId,
    limit: THREAD_PAGE_SIZE,
    before: typeof req.query.before === "string" ? req.query.before : undefined,
  });
  if (!thread || (!thread.root && thread.messages.length === 0)) throw new HttpError(404, "Thread not found");
  res.json({ success: true, data: thread });
});

export const updatePrefsHandler = handler(async (req, res) => {
  const { roomType, roomId } = roomParams(req);
  res.json({ success: true, data: await updateRoomPrefs(req.userId, roomType, roomId, req.body) });
});
