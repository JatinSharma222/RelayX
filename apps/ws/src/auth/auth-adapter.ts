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

export function readTokenFromCookieHeader(
  cookieHeader: string | undefined
): string | null {
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(";")) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex === -1) continue;

    const name = part.slice(0, separatorIndex).trim();

    if (name === AUTH_COOKIE_NAME) {
      const value = part.slice(separatorIndex + 1).trim();
      return value ? decodeURIComponent(value) : null;
    }
  }

  return null;
}

export class AuthAdapter {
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
