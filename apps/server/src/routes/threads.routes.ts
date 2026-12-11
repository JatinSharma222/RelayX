import { Router, type NextFunction, type Response } from "express";

import { authenticate, type AuthenticatedRequest } from "../middleware/auth.middleware";
import { getThreads } from "../services/threads.service";

const router = Router();

router.get("/", authenticate, async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const before = typeof req.query.before === "string" ? req.query.before : undefined;
    res.json({ success: true, data: await getThreads(req.userId!, before) });
  } catch (error) {
    next(error);
  }
});

export default router;
