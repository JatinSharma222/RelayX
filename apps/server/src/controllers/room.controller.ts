import type { NextFunction, Response } from "express";

import type { AuthenticatedRequest } from "../middleware/auth.middleware";
import { RoomTypeParam, updateRoomPrefs } from "../services/room-prefs.service";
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

export const updatePrefsHandler = handler(async (req, res) => {
  const { roomType, roomId } = roomParams(req);
  res.json({ success: true, data: await updateRoomPrefs(req.userId, roomType, roomId, req.body) });
});
