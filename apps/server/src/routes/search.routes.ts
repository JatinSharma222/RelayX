import { Router, type NextFunction, type Response } from "express";

import { authenticate, type AuthenticatedRequest } from "../middleware/auth.middleware";
import { searchLimiter } from "../middleware/rate-limit.middleware";
import { searchMessages } from "../services/search.service";

const router = Router();

router.get("/", authenticate, searchLimiter, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const before = typeof req.query.before === "string" ? req.query.before : undefined;
    res.json({ success: true, data: await searchMessages(req.userId!, req.query.q, before) });
  } catch (error) {
    next(error);
  }
});

export default router;
