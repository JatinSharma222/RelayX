import type { Response, NextFunction } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.middleware";
import { createDirectConversation, getUserConversations, isConversationParticipant } from "../services/conversation.service";
import { MessageService } from "../../../ws/src/services/message-service.ts";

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

const messageService = new MessageService();

export async function getConversationMessages(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.userId;
    const { conversationId } = req.params;

    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
      return;
    }

    if (typeof conversationId !== "string" || !conversationId.trim()) {
      res.status(400).json({
        success: false,
        message: "Valid conversationId is required",
      });
      return;
    }

    const isParticipant = await isConversationParticipant(
      conversationId,
      userId
    );

    if (!isParticipant) {
      res.status(404).json({
        success: false,
        message: "Conversation not found",
      });
      return;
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
      res.status(400).json({
        success: false,
        message: "Invalid pagination parameters",
      });
      return;
    }

    const history = await messageService.getMessageHistory({
      roomId: conversationId,
      roomType: "CONVERSATION",
      limit,
      before: typeof rawBefore === "string" ? rawBefore : undefined,
    });

    res.status(200).json({
      success: true,
      data: history,
    });
  } catch (error) {
    next(error);
  }
}
