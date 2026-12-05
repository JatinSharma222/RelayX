import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { getPublicUser, searchUsersHandler, updateMyProfile } from "../controllers/user.controller";

const router = Router();

router.get("/", authenticate, searchUsersHandler);
router.patch("/me", authenticate, updateMyProfile);
router.get("/:userId", getPublicUser);

export default router;
