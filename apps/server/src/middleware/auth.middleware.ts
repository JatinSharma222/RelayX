import type { Request, Response, NextFunction } from "express";
import { getSessionUser } from "@repo/database";

import { AUTH_COOKIE_NAME } from "../config/cookie";
import { verifyAccessToken } from "../utils/jwt";

export interface AuthenticatedRequest extends Request {
  userId?: string;
  username?: string;
  sessionId?: string;
}

/** Requires a token whose session hasn't ended. */
export async function authenticate(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = verifyAccessToken(req.cookies?.[AUTH_COOKIE_NAME]);
    const user = token && (await getSessionUser(token.sessionId, token.userId));

    if (!user) {
      res.status(401).json({
        success: false,
        message: "Please sign in",
      });
      return;
    }

    req.userId = user.id;
    req.username = user.username;
    req.sessionId = token.sessionId;
  } catch (error) {
    // We couldn't check. That's our problem, not a reason to sign anyone out.
    next(error);
    return;
  }

  next();
}
