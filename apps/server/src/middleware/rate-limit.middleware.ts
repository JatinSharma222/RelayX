import { ipKeyGenerator, rateLimit } from "express-rate-limit";

import type { AuthenticatedRequest } from "./auth.middleware";

// Load tests and the dev setup create and use many accounts from one IP.
const enabled = process.env.NODE_ENV === "production" || process.env.API_RATE_LIMITS === "on";

function limiter(
  windowMinutes: number,
  limit: number,
  message: string,
  keyGenerator?: (req: AuthenticatedRequest) => string
) {
  return rateLimit({
    windowMs: windowMinutes * 60_000,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => !enabled,
    message: { success: false, message },
    ...(keyGenerator ? { keyGenerator } : {}),
  });
}

const TOO_MANY_ATTEMPTS = "Too many attempts. Please try again later.";
const TOO_MANY_REQUESTS = "Too many requests. Please wait a moment.";

/**
 * Per-IP limits on the password endpoints: they slow down guessing, and each
 * argon2 hash takes ~64 MB, so a burst could exhaust a small server.
 */
export const loginLimiter = limiter(15, 20, TOO_MANY_ATTEMPTS);
export const signupLimiter = limiter(60, 10, TOO_MANY_ATTEMPTS);

/** Guessing the current password from a session someone left open. Goes after `authenticate`. */
export const changePasswordLimiter = limiter(15, 10, TOO_MANY_ATTEMPTS, (req) => req.userId ?? "");

/** Everything, per IP. Far above normal use, also for an office sharing one address. */
export const apiLimiter = limiter(1, 1_200, TOO_MANY_REQUESTS);

/**
 * Search is the most expensive request, and runs as you type. Counted per user
 * and IP, because many visitors share the demo account. Goes after `authenticate`.
 */
export const searchLimiter = limiter(
  1,
  120,
  "You're searching too quickly. Please wait a moment.",
  (req) => `${req.userId}:${ipKeyGenerator(req.ip ?? "")}`
);
