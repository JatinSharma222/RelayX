import { sql, type SQL } from "drizzle-orm";

import { HttpError } from "../utils/http-error";
import type { MentionItem } from "./mentions.service";

/** Shared by the lists that gather messages from many rooms (search, threads). */

/** Whether the message aliased `alias` is in a room the user can see. */
export function inVisibleRooms(alias: string, userId: string): SQL {
  const m = sql.identifier(alias);
  return sql`(
    ${m}.channel_id IN (
      SELECT c.id FROM channels c
      JOIN server_members sm ON sm.server_id = c.server_id AND sm.user_id = ${userId}
    )
    OR ${m}.conversation_id IN (
      SELECT id FROM conversations WHERE user_one_id = ${userId} OR user_two_id = ${userId}
    )
  )`;
}

/** Microseconds since the epoch: timestamps at full precision, unlike a JS Date. */
export function micros(timestamp: SQL): SQL {
  return sql`(extract(epoch FROM ${timestamp}) * 1000000)::bigint`;
}

/** `<microseconds>.<id>`: exact, so nothing is skipped or repeated between pages. */
export function toCursor(row: { micros: unknown; id: unknown }): string {
  return `${row.micros}.${row.id}`;
}

export function parseCursor(before: string | undefined): { micros: string; id: string } | null {
  if (before === undefined) return null;
  const [, time, id] = /^(\d{1,17})\.(\w+)$/.exec(before) ?? [];
  if (!time || !id) throw new HttpError(400, "Invalid cursor");
  return { micros: time, id };
}

/** Where a message is from, given the room columns selected with it. */
export function toRoom(row: Record<string, unknown>): MentionItem["room"] {
  return row.channel_id
    ? {
        type: "CHANNEL",
        id: row.channel_id as string,
        name: row.channel_name as string,
        serverId: row.server_id as string,
        serverName: row.server_name as string,
      }
    : { type: "CONVERSATION", id: row.conversation_id as string };
}
