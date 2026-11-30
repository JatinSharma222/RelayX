import type { Response, NextFunction } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware";
import { createDirectConversation, getUserConversations } from "../services/conversation.service";

export async function createConversation(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const currentUserId = req.userId;

    if (!currentUserId) {
      res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
      return;
    }

    const { targetUserId } = req.body;

    if (typeof targetUserId !== "string" || !targetUserId.trim()) {
      res.status(400).json({
        success: false,
        message: "Valid targetUserId is required",
      });
      return;
    }

    const result = await createDirectConversation(
      currentUserId,
      targetUserId
    );

    // 4. Return appropriate status
    res.status(result.created ? 201 : 200).json({
      success: true,
      message: result.created
        ? "Conversation created successfully"
        : "Conversation already exists",
      conversation: result.conversation,
    });
  } catch (error) {
    next(error);
  }
}

export async function getMyConversations(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.userId) {
      res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
      return;
    }

    const conversations = await getUserConversations(req.userId);

    res.status(200).json({
      success: true,
      data: conversations,
    });
  } catch (error) {
    next(error);
  }
}
