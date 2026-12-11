import type { IncomingHttpHeaders } from "node:http";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { db, users } from "@repo/database";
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

export class AuthAdapter {
  /** The signed-in user, or null if the token isn't valid. Rejects if the lookup itself fails. */
  public async authenticate(
    token: string
  ): Promise<PublicUser | null> {
    let userId: string;

    try {
      const payload = jwt.verify(token, getJwtSecret(), {
        algorithms: ["HS256"],
      });

      if (typeof payload === "string" || typeof payload.userId !== "string") {
        return null;
      }

      userId = payload.userId;
    } catch {
      return null;
    }

    const [user] = await db
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return user ?? null;
  }
}
