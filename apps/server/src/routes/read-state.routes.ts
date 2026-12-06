import { Router } from "express";

import { authenticate } from "../middleware/auth.middleware";
import { getMyReadStates } from "../controllers/read-state.controller";

const router = Router();

router.get("/", authenticate, getMyReadStates);

export default router;
