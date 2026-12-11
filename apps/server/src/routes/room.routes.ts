import { Router } from "express";

import { authenticate } from "../middleware/auth.middleware";
import { getThreadHandler, listPinsHandler, updatePrefsHandler } from "../controllers/room.controller";

const router = Router();

router.use(authenticate);
router.patch("/:roomType/:roomId/prefs", updatePrefsHandler);
router.get("/:roomType/:roomId/pins", listPinsHandler);
router.get("/:roomType/:roomId/threads/:rootId", getThreadHandler);

export default router;
