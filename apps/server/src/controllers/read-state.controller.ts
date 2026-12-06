import type { NextFunction, Response } from "express";

import type { AuthenticatedRequest } from "../middleware/auth.middleware";
import { getReadSummary } from "../services/read-state.service";

export async function getMyReadStates(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.userId) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    res.json({ success: true, data: await getReadSummary(req.userId) });
  } catch (error) {
    next(error);
  }
}
