import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { createConversation, getMyConversations, getConversationMessages } from "../controllers/conversation.controller";

const router = Router();

router.post("/", authenticate, createConversation);
router.get("/", authenticate, getMyConversations);
router.get(
  "/:conversationId/messages",
  authenticate,
  getConversationMessages
);

export default router;
