import { db } from "@repo/database";
import { parseSearch, type PublicUser } from "@repo/shared";
import { sql, type SQL } from "drizzle-orm";

import { HttpError } from "../utils/http-error";
import { inVisibleRooms, micros, parseCursor, toCursor, toRoom } from "./message-feed";
import type { MentionItem } from "./mentions.service";

const PAGE_SIZE = 25;

export type SearchItem = {
  message: { id: string; content: string; createdAt: string; threadRootId: string | null };
  sender: PublicUser;
  room: MentionItem["room"];
};

/**
 * Messages containing every word (or a word starting with it), newest first,
 * in rooms the user can see. `from:` takes a username or "me"; `in:` takes a
 * channel name, or a username for your direct messages with them.
 */
export async function searchMessages(userId: string, query: unknown, before?: string) {
  if (typeof query !== "string") throw new HttpError(400, "Type something to search for");
  const search = parseSearch(query);
  const cursor = parseCursor(before);
  if (search.words.length === 0 && !search.from && !search.in) return { items: [], nextCursor: null };

  const conditions: SQL[] = [sql`m.deleted_at IS NULL`, inVisibleRooms("m", userId)];

  if (search.words.length > 0) {
    // Words hold only letters, digits and inner dots, so quoting them is safe.
    const tsquery = search.words.map((word) => `'${word}':*`).join(" & ");
    conditions.push(sql`to_tsvector('simple', m.content) @@ to_tsquery('simple', ${tsquery})`);
  }
  if (search.from === "me") conditions.push(sql`m.sender_id = ${userId}`);
  else if (search.from) conditions.push(sql`u.username = ${search.from}`);
  if (search.in) {
    conditions.push(sql`(
      ch.name = ${search.in}
      OR m.conversation_id IN (
        SELECT dm.id FROM conversations dm
        JOIN users partner ON partner.id IN (dm.user_one_id, dm.user_two_id) AND partner.id <> ${userId}
        WHERE partner.username = ${search.in}
      )
    )`);
  }
  if (cursor) conditions.push(sql`(${micros(sql`m.created_at`)}, m.id) < (${cursor.micros}::bigint, ${cursor.id})`);

  const rows = (await db.execute(sql`
    SELECT
      m.id, m.content, m.created_at, m.sender_id, m.thread_root_id,
      ${micros(sql`m.created_at`)}::text AS micros,
      u.username, u.display_name, u.avatar_url,
      m.channel_id, ch.name AS channel_name, s.id AS server_id, s.name AS server_name,
      m.conversation_id
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    LEFT JOIN channels ch ON ch.id = m.channel_id
    LEFT JOIN servers s ON s.id = ch.server_id
    WHERE ${sql.join(conditions, sql` AND `)}
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT ${PAGE_SIZE + 1}
  `)) as unknown as Record<string, unknown>[];

  const page = rows.slice(0, PAGE_SIZE);
  const items = page.map((row): SearchItem => ({
    message: {
      id: row.id as string,
      content: row.content as string,
      createdAt: new Date(row.created_at as string).toISOString(),
      threadRootId: (row.thread_root_id as string | null) ?? null,
    },
    sender: {
      id: row.sender_id as string,
      username: row.username as string,
      displayName: row.display_name as string,
      avatarUrl: (row.avatar_url as string | null) ?? null,
    },
    room: toRoom(row),
  }));

  const last = page[page.length - 1];
  return {
    items,
    nextCursor: rows.length > PAGE_SIZE && last ? toCursor({ micros: last.micros, id: last.id }) : null,
  };
}
