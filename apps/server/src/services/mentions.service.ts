import { db, users } from "@repo/database";
import { eq, sql, type SQL } from "drizzle-orm";

import { HttpError } from "../utils/http-error";

const PAGE_SIZE = 30;

/**
 * Postgres regex for "@username" as a whole word (usernames are [a-z0-9_],
 * so they need no escaping).
 */
export function mentionPattern(username: string): SQL {
  return sql`('(^|[^[:alnum:]_@])@' || ${username} || '([^[:alnum:]_]|$)')`;
}

export async function getUsername(userId: string): Promise<string> {
  const [user] = await db.select({ username: users.username }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new HttpError(404, "User not found");
  return user.username;
}

export type MentionItem = {
  message: { id: string; content: string; createdAt: string; senderId: string; threadRootId: string | null };
  sender: { id: string; username: string; displayName: string; avatarUrl: string | null };
  room:
    | { type: "CHANNEL"; id: string; name: string; serverId: string; serverName: string }
    | { type: "CONVERSATION"; id: string };
};

/** Newest first, messages from others that @mention the user, in rooms they can see. */
export async function getMentions(userId: string, before?: string) {
  const username = await getUsername(userId);
  const cursor = before ? new Date(before) : null;
  if (cursor && Number.isNaN(cursor.getTime())) throw new HttpError(400, "Invalid cursor");

  const rows = (await db.execute(sql`
    SELECT
      m.id, m.content, m.created_at, m.sender_id, m.thread_root_id,
      u.username, u.display_name, u.avatar_url,
      m.channel_id, ch.name AS channel_name, s.id AS server_id, s.name AS server_name,
      m.conversation_id
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    LEFT JOIN channels ch ON ch.id = m.channel_id
    LEFT JOIN servers s ON s.id = ch.server_id
    LEFT JOIN server_members sm ON sm.server_id = ch.server_id AND sm.user_id = ${userId}
    LEFT JOIN conversations c ON c.id = m.conversation_id
    WHERE m.deleted_at IS NULL
      AND m.sender_id <> ${userId}
      AND m.content ~ ${mentionPattern(username)}
      AND (sm.user_id IS NOT NULL OR c.user_one_id = ${userId} OR c.user_two_id = ${userId})
      ${cursor ? sql`AND m.created_at < ${cursor.toISOString()}` : sql``}
    ORDER BY m.created_at DESC
    LIMIT ${PAGE_SIZE + 1}
  `)) as unknown as Record<string, unknown>[];

  const page = rows.slice(0, PAGE_SIZE);
  const items: MentionItem[] = page.map((row) => ({
    message: {
      id: row.id as string,
      content: row.content as string,
      createdAt: new Date(row.created_at as string).toISOString(),
      senderId: row.sender_id as string,
      threadRootId: (row.thread_root_id as string | null) ?? null,
    },
    sender: {
      id: row.sender_id as string,
      username: row.username as string,
      displayName: row.display_name as string,
      avatarUrl: (row.avatar_url as string | null) ?? null,
    },
    room: row.channel_id
      ? {
          type: "CHANNEL",
          id: row.channel_id as string,
          name: row.channel_name as string,
          serverId: row.server_id as string,
          serverName: row.server_name as string,
        }
      : { type: "CONVERSATION", id: row.conversation_id as string },
  }));

  return {
    items,
    nextCursor: rows.length > PAGE_SIZE ? items[items.length - 1]!.message.createdAt : null,
  };
}
