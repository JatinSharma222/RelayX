import { and, desc, eq, gt, lt, ne, sql, type SQL } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { db, SESSION_TTL_MS, sessions } from "@repo/database";

import { publishRoomEvent } from "../lib/redis";
import { HttpError } from "../utils/http-error";

const USER_AGENT_MAX_LENGTH = 300;
const LIST_LIMIT = 50;

/**
 * Accounts many strangers use at once (the public demo). They only get to see
 * and end their own session, not each other's.
 */
const SHARED_ACCOUNTS = new Set(
  (process.env.SHARED_ACCOUNTS ?? "").split(",").map((username) => username.trim()).filter(Boolean)
);

type Viewer = { userId: string; username: string; sessionId: string };

/** Starts a session for a user who just proved who they are. */
export async function createSession(userId: string, userAgent: string | undefined): Promise<string> {
  await db.delete(sessions).where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, sql`now()`)));

  const id = createId();
  await db.insert(sessions).values({
    id,
    userId,
    userAgent: userAgent?.slice(0, USER_AGENT_MAX_LENGTH) || null,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });
  return id;
}

/** Deletes sessions and disconnects whoever is using them, on every gateway. */
async function endSessions(userId: string, which: SQL): Promise<number> {
  const ended = await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), which))
    .returning({ id: sessions.id });

  if (ended.length > 0) {
    await publishRoomEvent({
      type: "SESSIONS_ENDED",
      userId,
      payload: { sessionIds: ended.map((session) => session.id) },
    });
  }
  return ended.length;
}

export async function endOwnSession(userId: string, sessionId: string): Promise<void> {
  await endSessions(userId, eq(sessions.id, sessionId));
}

/** Where the user is signed in, most recently used first. */
export async function listSessions({ userId, username, sessionId }: Viewer) {
  const rows = await db
    .select({
      id: sessions.id,
      userAgent: sessions.userAgent,
      createdAt: sessions.createdAt,
      lastUsedAt: sessions.lastUsedAt,
    })
    .from(sessions)
    .where(
      and(
        eq(sessions.userId, userId),
        gt(sessions.expiresAt, sql`now()`),
        SHARED_ACCOUNTS.has(username) ? eq(sessions.id, sessionId) : undefined
      )
    )
    .orderBy(desc(sql`${sessions.id} = ${sessionId}`), desc(sessions.lastUsedAt))
    .limit(LIST_LIMIT);

  return rows.map((row) => ({ ...row, current: row.id === sessionId }));
}

/** Signs out one other device. */
export async function endSession(viewer: Viewer, sessionId: string): Promise<void> {
  if (sessionId !== viewer.sessionId) requireOwnAccount(viewer);
  if ((await endSessions(viewer.userId, eq(sessions.id, sessionId))) === 0) {
    throw new HttpError(404, "That device is already signed out");
  }
}

/** Signs out every device but this one. Resolves to how many there were. */
export async function endOtherSessions(viewer: Viewer): Promise<number> {
  requireOwnAccount(viewer);
  return endSessions(viewer.userId, ne(sessions.id, viewer.sessionId));
}

function requireOwnAccount({ username }: Viewer): void {
  if (SHARED_ACCOUNTS.has(username)) {
    throw new HttpError(403, "This account is shared, so you can only sign yourself out");
  }
}
