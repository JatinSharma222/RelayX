import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { createConversation } from "../controllers/conversation.controller";

const router = Router();

router.post("/", authenticate, createConversation);

export default router;
