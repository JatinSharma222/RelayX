import { Router } from "express";
import { signup, login, getMe, logout } from "../controllers/auth.controller";
import { authenticate } from "../middleware/auth.middleware";
import { loginLimiter, signupLimiter } from "../middleware/rate-limit.middleware";

const router = Router();

router.post("/signup", signupLimiter, signup);
router.post("/login", loginLimiter, login);
router.get("/me", authenticate, getMe);
router.post("/logout", logout);

export default router;
