import { rateLimit } from "express-rate-limit";

const isProduction = process.env.NODE_ENV === "production";

function authLimiter(windowMinutes: number, limit: number) {
  return rateLimit({
    windowMs: windowMinutes * 60_000,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    // Load tests and the dev setup create and sign in many users from one IP.
    skip: () => !isProduction,
    message: { success: false, message: "Too many attempts. Please try again later." },
  });
}

/**
 * Per-IP limits on the password endpoints: they slow down guessing, and each
 * argon2 hash takes ~64 MB, so a burst could exhaust a small server.
 */
export const loginLimiter = authLimiter(15, 20);
export const signupLimiter = authLimiter(60, 10);
