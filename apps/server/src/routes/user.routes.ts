import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { getPublicUser, updateMyProfile } from "../controllers/user.controller";

const router = Router();

router.patch("/me", authenticate, updateMyProfile);
router.get("/:userId", getPublicUser);

export default router;
