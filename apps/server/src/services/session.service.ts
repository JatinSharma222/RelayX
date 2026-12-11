import { and, desc, eq, gt, lt, ne, sql, type SQL } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { db, SESSION_TTL_MS, sessions, users } from "@repo/database";
import { ChangePasswordSchema } from "@repo/shared";

import { publishRoomEvent } from "../lib/redis";
import { HttpError } from "../utils/http-error";
import { hashPassword, verifyPassword } from "../utils/password";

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

async function deleteSessions(tx: Pick<typeof db, "delete">, userId: string, which: SQL): Promise<string[]> {
  const ended = await tx
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), which))
    .returning({ id: sessions.id });
  return ended.map((session) => session.id);
}

/** Disconnects whoever is using these sessions, on every gateway. Call once the delete is committed. */
async function announceEnded(userId: string, sessionIds: string[]): Promise<void> {
  if (sessionIds.length === 0) return;
  await publishRoomEvent({ type: "SESSIONS_ENDED", userId, payload: { sessionIds } });
}

async function endSessions(userId: string, which: SQL): Promise<number> {
  const ended = await deleteSessions(db, userId, which);
  await announceEnded(userId, ended);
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

/**
 * Sets a new password and signs out every other device: if someone else knew
 * the old one, they're gone too.
 */
export async function changePassword(viewer: Viewer, input: unknown): Promise<void> {
  // Any visitor could lock all the others out.
  requireOwnAccount(viewer, "This account is shared, so its password can't be changed");
  const { currentPassword, newPassword } = ChangePasswordSchema.parse(input);

  const [user] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, viewer.userId));

  // Not a 401: the session is fine, and clients take a 401 to mean it isn't.
  if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new HttpError(400, "That's not your current password", "currentPassword");
  }
  if (newPassword === currentPassword) {
    throw new HttpError(400, "Choose a password you're not using already", "newPassword");
  }

  const passwordHash = await hashPassword(newPassword);

  const ended = await db.transaction(async (tx) => {
    // Only if it's still the password we checked, in case of two changes at once.
    const [changed] = await tx
      .update(users)
      .set({ passwordHash, updatedAt: sql`now()` })
      .where(and(eq(users.id, viewer.userId), eq(users.passwordHash, user.passwordHash)))
      .returning({ id: users.id });
    if (!changed) throw new HttpError(409, "Your password was just changed somewhere else");

    return deleteSessions(tx, viewer.userId, ne(sessions.id, viewer.sessionId));
  });

  await announceEnded(viewer.userId, ended);
}

function requireOwnAccount(
  { username }: Viewer,
  message = "This account is shared, so you can only sign yourself out"
): void {
  if (SHARED_ACCOUNTS.has(username)) throw new HttpError(403, message);
}
