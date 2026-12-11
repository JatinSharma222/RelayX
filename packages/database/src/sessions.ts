import { and, eq, gt, inArray, lt, sql } from 'drizzle-orm';

import { db } from './client';
import { sessions, users } from './schema';

/** How long a sign-in lasts. */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Recording every request would mean a write per request; this is precise enough for a device list. */
const TOUCH_AFTER_MS = 5 * 60 * 1000;

/**
 * The user of a session that hasn't ended or expired, else null. A signed token
 * alone proves nothing: this is what makes signing out take effect.
 */
export async function getSessionUser(sessionId: string, userId: string) {
  const [row] = await db
    .select({
      lastUsedAt: sessions.lastUsedAt,
      user: {
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId), gt(sessions.expiresAt, sql`now()`)))
    .limit(1);

  if (!row) return null;

  if (Date.now() - row.lastUsedAt.getTime() > TOUCH_AFTER_MS) {
    touchSessions([sessionId]).catch(() => {}); // not worth failing a request over
  }

  return row.user;
}

async function touchSessions(sessionIds: string[]): Promise<void> {
  await db
    .update(sessions)
    .set({ lastUsedAt: sql`now()` })
    .where(and(inArray(sessions.id, sessionIds), lt(sessions.lastUsedAt, new Date(Date.now() - TOUCH_AFTER_MS))));
}

/** Of these sessions, all in use right now, the ones still valid. */
export async function checkActiveSessions(sessionIds: string[]): Promise<Set<string>> {
  if (sessionIds.length === 0) return new Set();
  const rows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(inArray(sessions.id, sessionIds), gt(sessions.expiresAt, sql`now()`)));
  await touchSessions(sessionIds);
  return new Set(rows.map((row) => row.id));
}
