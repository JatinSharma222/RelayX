import { Router } from "express";

import { authenticate } from "../middleware/auth.middleware";
import { listPinsHandler, updatePrefsHandler } from "../controllers/room.controller";

const router = Router();

router.use(authenticate);
router.patch("/:roomType/:roomId/prefs", updatePrefsHandler);
router.get("/:roomType/:roomId/pins", listPinsHandler);

export default router;
