import { SESSION_TTL_MS } from "@repo/database";

export const AUTH_COOKIE_NAME = "relayx_access_token";

export const authCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_TTL_MS,
};
