import { loginUser, registerUser, getUserById } from "../services/auth.service";
import {
  changePassword,
  createSession,
  endOtherSessions,
  endOwnSession,
  endSession,
  listSessions,
} from "../services/session.service";
import { HttpError } from "../utils/http-error";
import { generateAccessToken, verifyAccessToken } from "../utils/jwt";
import {
  AUTH_COOKIE_NAME,
  authCookieOptions,
} from "../config/cookie";
import type { AuthenticatedRequest } from "../middleware/auth.middleware";
import type { Request, Response, NextFunction } from "express";

export async function signup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await registerUser(req.body);

    res.status(201).json({
      success: true,
      message: "Account created successfully",
      user,
    });
  } catch (error) {
    next(error);
  }
}

export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await loginUser(req.body);

    const sessionId = await createSession(user.id, req.headers["user-agent"]);
    const token = generateAccessToken({ userId: user.id, sessionId });

    res.cookie(
      AUTH_COOKIE_NAME,
      token,
      authCookieOptions
    );

    res.status(200).json({
      success: true,
      message: "Login successful",
      user,
    });
  } catch (error) {
    next(error);
  }
}

export async function getMe(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.userId;

    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
      return;
    }

    const user = await getUserById(userId);

    if (!user) {
      res.status(404).json({
        success: false,
        message: "User not found",
      });
      return;
    }

    res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    next(error);
  }
}

/** Ends the session itself, so the token is useless from here on, wherever it is. */
export async function logout(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = verifyAccessToken(req.cookies?.[AUTH_COOKIE_NAME]);
    if (token) await endOwnSession(token.userId, token.sessionId);

    res.clearCookie(AUTH_COOKIE_NAME, authCookieOptions);

    res.status(200).json({
      success: true,
      message: "Logged out successfully",
    });
  } catch (error) {
    next(error);
  }
}

function viewer(req: AuthenticatedRequest) {
  const { userId, username, sessionId } = req;
  if (!userId || !username || !sessionId) throw new HttpError(401, "Unauthorized");
  return { userId, username, sessionId };
}

export async function getSessions(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({ success: true, data: await listSessions(viewer(req)) });
  } catch (error) {
    next(error);
  }
}

export async function deleteSession(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { sessionId } = req.params;
    if (typeof sessionId !== "string" || !sessionId) throw new HttpError(400, "Valid sessionId is required");
    await endSession(viewer(req), sessionId);
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

export async function updatePassword(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    await changePassword(viewer(req), req.body);
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

export async function deleteOtherSessions(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    res.json({ success: true, data: { ended: await endOtherSessions(viewer(req)) } });
  } catch (error) {
    next(error);
  }
}
