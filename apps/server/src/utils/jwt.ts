import jwt from "jsonwebtoken";
import { SESSION_TTL_MS } from "@repo/database";

export type AccessTokenPayload = { userId: string; sessionId: string };

// Retrieve and validate the secret
function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("JWT_SECRET is not configured");
  }

  return secret;
}

/** A token for a session. It's only worth something while that session exists. */
export function generateAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: "HS256",
    expiresIn: SESSION_TTL_MS / 1000,
  });
}

/** Null if the token is forged, expired or not one of ours. */
export function verifyAccessToken(token: unknown): AccessTokenPayload | null {
  if (typeof token !== "string" || !token) return null;
  const secret = getJwtSecret();

  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (
      typeof payload === "string" ||
      typeof payload.userId !== "string" ||
      typeof payload.sessionId !== "string"
    ) {
      return null;
    }
    return { userId: payload.userId, sessionId: payload.sessionId };
  } catch {
    return null;
  }
}
