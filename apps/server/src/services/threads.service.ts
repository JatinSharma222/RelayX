import { db, users } from "@repo/database";
import type { PublicUser, ThreadSummary } from "@repo/shared";
import { inArray, sql } from "drizzle-orm";

import { MessageService } from "../../../ws/src/services/message-service.ts";
import { HttpError } from "../utils/http-error";
import { getUsername, mentionPattern, type MentionItem } from "./mentions.service";

const PAGE_SIZE = 20;
/** Newest replies shown under each thread. */
const LATEST_REPLIES = 2;

const messageService = new MessageService();

type ThreadMessage = { id: string; content: string; createdAt: string; sender: PublicUser };

export type ThreadItem = {
  room: MentionItem["room"];
  root: ThreadMessage;
  thread: ThreadSummary;
  /** Oldest first. */
  latestReplies: ThreadMessage[];
};

type Row = Record<string, unknown>;

/** `<microseconds of the last reply>.<root id>`: exact, so no thread is skipped or repeated. */
function parseCursor(before: string | undefined): { micros: string; id: string } | null {
  if (before === undefined) return null;
  const [, micros, id] = /^(\d{1,17})\.(\w+)$/.exec(before) ?? [];
  if (!micros || !id) throw new HttpError(400, "Invalid cursor");
  return { micros, id };
}

/**
 * Threads the user is part of — they started it, replied, or were @mentioned
 * in it — in rooms they can see, most recent reply first.
 */
export async function getThreads(userId: string, before?: string) {
  const mentioned = mentionPattern(await getUsername(userId));
  const cursor = parseCursor(before);

  const rows = (await db.execute(sql`
    SELECT
      root.id, root.content, root.created_at, root.sender_id,
      root.channel_id, ch.name AS channel_name, s.id AS server_id, s.name AS server_name,
      root.conversation_id,
      t.last_micros::text AS last_micros
    FROM messages root
    JOIN LATERAL (
      SELECT
        (extract(epoch FROM max(r.created_at)) * 1000000)::bigint AS last_micros,
        bool_or(r.sender_id = ${userId} OR r.content ~ ${mentioned}) AS involved
      FROM messages r
      WHERE r.thread_root_id = root.id AND r.deleted_at IS NULL
    ) t ON t.last_micros IS NOT NULL
    LEFT JOIN channels ch ON ch.id = root.channel_id
    LEFT JOIN servers s ON s.id = ch.server_id
    WHERE root.id IN (
        SELECT r.thread_root_id FROM messages r
        WHERE r.thread_root_id IS NOT NULL
          AND (
            r.channel_id IN (
              SELECT c.id FROM channels c
              JOIN server_members sm ON sm.server_id = c.server_id AND sm.user_id = ${userId}
            )
            OR r.conversation_id IN (
              SELECT id FROM conversations WHERE user_one_id = ${userId} OR user_two_id = ${userId}
            )
          )
      )
      AND root.deleted_at IS NULL
      AND (t.involved OR root.sender_id = ${userId} OR root.content ~ ${mentioned})
      ${cursor ? sql`AND (t.last_micros, root.id) < (${cursor.micros}::bigint, ${cursor.id})` : sql``}
    ORDER BY t.last_micros DESC, root.id DESC
    LIMIT ${PAGE_SIZE + 1}
  `)) as unknown as Row[];

  const page = rows.slice(0, PAGE_SIZE);
  const rootIds = page.map((row) => row.id as string);
  const [threads, replyRows] = await Promise.all([
    messageService.getThreadSummaries(rootIds),
    latestReplies(rootIds),
  ]);
  const people = await getPeople([...page, ...replyRows].map((row) => row.sender_id as string));

  const toMessage = (row: Row): ThreadMessage => ({
    id: row.id as string,
    content: row.content as string,
    createdAt: new Date(row.created_at as string).toISOString(),
    sender: people.get(row.sender_id as string)!,
  });

  const items = page.flatMap((row): ThreadItem[] => {
    const thread = threads.get(row.id as string);
    if (!thread) return []; // its last reply was deleted a moment ago
    return [
      {
        room: row.channel_id
          ? {
              type: "CHANNEL",
              id: row.channel_id as string,
              name: row.channel_name as string,
              serverId: row.server_id as string,
              serverName: row.server_name as string,
            }
          : { type: "CONVERSATION", id: row.conversation_id as string },
        root: toMessage(row),
        thread,
        latestReplies: replyRows.filter((reply) => reply.thread_root_id === row.id).map(toMessage),
      },
    ];
  });

  const last = page[page.length - 1];
  return {
    items,
    nextCursor: rows.length > PAGE_SIZE && last ? `${last.last_micros}.${last.id}` : null,
  };
}

async function latestReplies(rootIds: string[]): Promise<Row[]> {
  if (rootIds.length === 0) return [];
  return (await db.execute(sql`
    SELECT id, content, created_at, sender_id, thread_root_id FROM (
      SELECT *, row_number() OVER (PARTITION BY thread_root_id ORDER BY created_at DESC, id DESC) AS n
      FROM messages
      WHERE thread_root_id IN ${rootIds} AND deleted_at IS NULL
    ) replies
    WHERE n <= ${LATEST_REPLIES}
    ORDER BY created_at, id
  `)) as unknown as Row[];
}

async function getPeople(ids: string[]): Promise<Map<string, PublicUser>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, username: users.username, displayName: users.displayName, avatarUrl: users.avatarUrl })
    .from(users)
    .where(inArray(users.id, [...new Set(ids)]));
  return new Map(rows.map((row) => [row.id, row]));
}
