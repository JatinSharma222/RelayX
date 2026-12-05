import type { Request, Response, NextFunction } from "express";
import { getPublicUserById, searchUsers, updateUserProfile } from "../services/user.service";
import type { AuthenticatedRequest } from "../middleware/auth.middleware";

export async function getPublicUser(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { userId } = req.params;

    if (typeof userId !== "string" || !userId.trim()) {
      res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
      return;
    }

    const user = await getPublicUserById(userId);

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

export async function updateMyProfile(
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

    const updatedUser = await updateUserProfile(userId, req.body);

    if (!updatedUser) {
      res.status(404).json({
        success: false,
        message: "User not found",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      user: updatedUser,
    });
  } catch (error) {
    next(error);
  }
}

export async function searchUsersHandler(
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

    const rawQuery = req.query.query;
    const query = typeof rawQuery === "string" ? rawQuery.trim() : "";

    if (!query || query.length > 64) {
      res.status(400).json({
        success: false,
        message: "query must be between 1 and 64 characters",
      });
      return;
    }

    const results = await searchUsers(userId, query);

    res.status(200).json({
      success: true,
      data: results,
    });
  } catch (error) {
    next(error);
  }
}
