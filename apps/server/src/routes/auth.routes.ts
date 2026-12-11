import { Router } from "express";
import {
  deleteOtherSessions,
  deleteSession,
  getMe,
  getSessions,
  login,
  logout,
  signup,
  updatePassword,
} from "../controllers/auth.controller";
import { authenticate } from "../middleware/auth.middleware";
import { changePasswordLimiter, loginLimiter, signupLimiter } from "../middleware/rate-limit.middleware";

const router = Router();

router.post("/signup", signupLimiter, signup);
router.post("/login", loginLimiter, login);
router.get("/me", authenticate, getMe);
router.post("/logout", logout);
router.post("/password", authenticate, changePasswordLimiter, updatePassword);
router.get("/sessions", authenticate, getSessions);
/** All but the one making the request. */
router.delete("/sessions", authenticate, deleteOtherSessions);
router.delete("/sessions/:sessionId", authenticate, deleteSession);

export default router;
