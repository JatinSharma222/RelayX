import { db } from "@repo/database";
import { sql } from "drizzle-orm";

import { getUsername, mentionPattern } from "./mentions.service";

/** Counts stop here; the UI shows "99+". */
const UNREAD_CAP = 100;

export type RoomReadSummary = {
  roomType: "CHANNEL" | "CONVERSATION";
  roomId: string;
  /** Messages from others after the marker (capped). */
  unreadCount: number;
  /** Of those, how many @mention you. */
  mentionCount: number;
  lastReadMessageId: string | null;
  /** The user's marker; for channels never read, when they joined the server. */
  lastReadAt: string | null;
  /** When you pinned the room to the top of your sidebar, if you did. */
  pinnedAt: string | null;
  muted: boolean;
  /** Channels only: the server the channel belongs to. */
  serverId?: string;
  /** Conversations only: how far the other participant has read. */
  peerLastReadMessageId?: string | null;
  peerLastReadAt?: string | null;
};

type Row = Record<string, unknown>;

function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return new Date(value as string | Date).toISOString();
}

/** Read markers and unread counts for every room the user can see. */
export async function getReadSummary(userId: string): Promise<RoomReadSummary[]> {
  const mentioned = mentionPattern(await getUsername(userId));

  const [conversationRows, channelRows] = await Promise.all([
    db.execute(sql`
      SELECT
        c.id AS room_id,
        rs.last_read_message_id,
        rs.last_read_at,
        prs.last_read_message_id AS peer_last_read_message_id,
        prs.last_read_at AS peer_last_read_at,
        rp.pinned_at,
        COALESCE(rp.muted, false) AS muted,
        (
          SELECT count(*)::int FROM (
            SELECT 1 FROM messages m
            WHERE m.conversation_id = c.id
              AND m.sender_id <> ${userId}
              AND m.deleted_at IS NULL
              AND (rs.last_read_at IS NULL OR m.created_at > rs.last_read_at)
            LIMIT ${UNREAD_CAP}
          ) unread
        ) AS unread_count,
        (
          SELECT count(*)::int FROM (
            SELECT 1 FROM messages m
            WHERE m.conversation_id = c.id
              AND m.sender_id <> ${userId}
              AND m.deleted_at IS NULL
              AND (rs.last_read_at IS NULL OR m.created_at > rs.last_read_at)
              AND m.content ~ ${mentioned}
            LIMIT ${UNREAD_CAP}
          ) mentioned
        ) AS mention_count
      FROM conversations c
      LEFT JOIN read_states rs ON rs.conversation_id = c.id AND rs.user_id = ${userId}
      LEFT JOIN read_states prs ON prs.conversation_id = c.id AND prs.user_id <> ${userId}
      LEFT JOIN room_prefs rp ON rp.conversation_id = c.id AND rp.user_id = ${userId}
      WHERE c.user_one_id = ${userId} OR c.user_two_id = ${userId}
    `),
    db.execute(sql`
      SELECT
        ch.id AS room_id,
        ch.server_id,
        rs.last_read_message_id,
        COALESCE(rs.last_read_at, sm.joined_at) AS last_read_at,
        rp.pinned_at,
        COALESCE(rp.muted, false) AS muted,
        (
          SELECT count(*)::int FROM (
            SELECT 1 FROM messages m
            WHERE m.channel_id = ch.id
              AND m.sender_id <> ${userId}
              AND m.deleted_at IS NULL
              AND m.created_at > COALESCE(rs.last_read_at, sm.joined_at)
            LIMIT ${UNREAD_CAP}
          ) unread
        ) AS unread_count,
        (
          SELECT count(*)::int FROM (
            SELECT 1 FROM messages m
            WHERE m.channel_id = ch.id
              AND m.sender_id <> ${userId}
              AND m.deleted_at IS NULL
              AND m.created_at > COALESCE(rs.last_read_at, sm.joined_at)
              AND m.content ~ ${mentioned}
            LIMIT ${UNREAD_CAP}
          ) mentioned
        ) AS mention_count
      FROM channels ch
      JOIN server_members sm ON sm.server_id = ch.server_id AND sm.user_id = ${userId}
      LEFT JOIN read_states rs ON rs.channel_id = ch.id AND rs.user_id = ${userId}
      LEFT JOIN room_prefs rp ON rp.channel_id = ch.id AND rp.user_id = ${userId}
    `),
  ]);

  const conversations = (conversationRows as unknown as Row[]).map((row) => ({
    roomType: "CONVERSATION" as const,
    roomId: row.room_id as string,
    unreadCount: Number(row.unread_count ?? 0),
    mentionCount: Number(row.mention_count ?? 0),
    lastReadMessageId: (row.last_read_message_id as string | null) ?? null,
    lastReadAt: iso(row.last_read_at),
    pinnedAt: iso(row.pinned_at),
    muted: Boolean(row.muted),
    peerLastReadMessageId: (row.peer_last_read_message_id as string | null) ?? null,
    peerLastReadAt: iso(row.peer_last_read_at),
  }));

  const channels = (channelRows as unknown as Row[]).map((row) => ({
    roomType: "CHANNEL" as const,
    roomId: row.room_id as string,
    serverId: row.server_id as string,
    unreadCount: Number(row.unread_count ?? 0),
    mentionCount: Number(row.mention_count ?? 0),
    lastReadMessageId: (row.last_read_message_id as string | null) ?? null,
    lastReadAt: iso(row.last_read_at),
    pinnedAt: iso(row.pinned_at),
    muted: Boolean(row.muted),
  }));

  return [...conversations, ...channels];
}
