import { Router } from "express";

import { authenticate } from "../middleware/auth.middleware";
import { updatePrefsHandler } from "../controllers/room.controller";

const router = Router();

router.use(authenticate);
router.patch("/:roomType/:roomId/prefs", updatePrefsHandler);

export default router;
