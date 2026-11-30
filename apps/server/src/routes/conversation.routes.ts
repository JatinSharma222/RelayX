import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { createConversation, getMyConversations } from "../controllers/conversation.controller";

const router = Router();

router.post("/", authenticate, createConversation);
router.get("/", authenticate, getMyConversations);

export default router;
