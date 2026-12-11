import type { IncomingHttpHeaders } from "node:http";
import jwt from "jsonwebtoken";
import { getSessionUser } from "@repo/database";
import type { PublicUser } from "@repo/shared";

// Must match the cookie name set by the HTTP server (apps/server/src/config/cookie.ts)
export const AUTH_COOKIE_NAME = "relayx_access_token";

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("JWT_SECRET is not configured");
  }

  return secret;
}

/**
 * The session token on a connection request: browsers send it in the cookie,
 * other clients can use `Authorization: Bearer <token>`.
 */
export function readToken(headers: IncomingHttpHeaders): string | null {
  const bearer = /^Bearer (\S+)$/i.exec(headers.authorization ?? "")?.[1];
  return bearer ?? readTokenFromCookieHeader(headers.cookie);
}

function readTokenFromCookieHeader(
  cookieHeader: string | undefined
): string | null {
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(";")) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex === -1) continue;

    const name = part.slice(0, separatorIndex).trim();

    if (name === AUTH_COOKIE_NAME) {
      // Tokens are URL-safe, so there's nothing to decode (and junk can't throw).
      return part.slice(separatorIndex + 1).trim() || null;
    }
  }

  return null;
}

export type Session = { id: string; user: PublicUser };

export class AuthAdapter {
  /**
   * The session a token belongs to, or null if it's forged, expired or signed
   * out. Rejects if the lookup itself fails.
   */
  public async authenticate(token: string): Promise<Session | null> {
    const secret = getJwtSecret();
    let payload: string | jwt.JwtPayload;

    try {
      payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    } catch {
      return null;
    }

    if (
      typeof payload === "string" ||
      typeof payload.userId !== "string" ||
      typeof payload.sessionId !== "string"
    ) {
      return null;
    }

    const user = await getSessionUser(payload.sessionId, payload.userId);
    return user && { id: payload.sessionId, user };
  }
}
