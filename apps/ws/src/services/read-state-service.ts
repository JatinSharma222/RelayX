import { db, messages, readStates } from "@repo/database";
import { createId } from "@paralleldrive/cuid2";
import { and, desc, eq, isNull, lt, ne, sql } from "drizzle-orm";

import type { RoomType, UserId } from "@repo/shared";

export type ReadState = {
  lastReadMessageId: string;
  lastReadAt: Date;
};

export class ReadStateService {
  /**
   * Moves the user's read marker forward to `messageId` (never backwards).
   * Returns the new marker, or null if the message isn't in the room or the
   * marker was already at or past it.
   */
  public async markRead(
    userId: UserId,
    roomId: string,
    roomType: RoomType,
    messageId: string
  ): Promise<ReadState | null> {
    const roomColumn = roomType === "CHANNEL" ? messages.channelId : messages.conversationId;

    const [message] = await db
      .select({ id: messages.id, createdAt: messages.createdAt })
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(roomColumn, roomId)))
      .limit(1);

    if (!message) return null;

    // Clients only see millisecond timestamps, so "read up to this message"
    // covers its whole millisecond (Postgres stores microseconds).
    const createdAt = sql<Date>`(
      SELECT date_trunc('milliseconds', ${messages.createdAt}) + interval '999 microseconds'
      FROM ${messages} WHERE ${messages.id} = ${message.id}
    )`;

    const target = roomType === "CHANNEL"
      ? { channelId: roomId, conversationId: null }
      : { channelId: null, conversationId: roomId };

    const conflictTarget = roomType === "CHANNEL"
      ? [readStates.userId, readStates.channelId]
      : [readStates.userId, readStates.conversationId];

    const [row] = await db
      .insert(readStates)
      .values({
        id: createId(),
        userId,
        ...target,
        lastReadMessageId: message.id,
        lastReadAt: createdAt,
      })
      .onConflictDoUpdate({
        target: conflictTarget,
        set: {
          lastReadMessageId: message.id,
          lastReadAt: createdAt,
          updatedAt: sql`now()`,
        },
        // Only ever move forward.
        setWhere: lt(readStates.lastReadAt, createdAt),
      })
      .returning({
        lastReadMessageId: readStates.lastReadMessageId,
        lastReadAt: readStates.lastReadAt,
      });

    return row ?? null;
  }

  /**
   * Moves the marker back to just before `messageId` (or before the newest
   * message from someone else), so the room shows as unread again.
   */
  public async markUnread(
    userId: UserId,
    roomId: string,
    roomType: RoomType,
    messageId?: string
  ): Promise<ReadState | null> {
    const roomColumn = roomType === "CHANNEL" ? messages.channelId : messages.conversationId;

    const [message] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(
        messageId
          ? and(eq(messages.id, messageId), eq(roomColumn, roomId))
          : and(eq(roomColumn, roomId), ne(messages.senderId, userId), isNull(messages.deletedAt))
      )
      .orderBy(desc(messages.createdAt))
      .limit(1);

    if (!message) return null;

    // Just before that message's millisecond (markers cover whole milliseconds).
    const before = sql<Date>`(
      SELECT date_trunc('milliseconds', ${messages.createdAt}) - interval '1 microsecond'
      FROM ${messages} WHERE ${messages.id} = ${message.id}
    )`;

    const target = roomType === "CHANNEL"
      ? { channelId: roomId, conversationId: null }
      : { channelId: null, conversationId: roomId };

    const [row] = await db
      .insert(readStates)
      .values({ id: createId(), userId, ...target, lastReadMessageId: message.id, lastReadAt: before })
      .onConflictDoUpdate({
        target: roomType === "CHANNEL" ? [readStates.userId, readStates.channelId] : [readStates.userId, readStates.conversationId],
        set: { lastReadMessageId: message.id, lastReadAt: before, updatedAt: sql`now()` },
      })
      .returning({ lastReadMessageId: readStates.lastReadMessageId, lastReadAt: readStates.lastReadAt });

    return row ?? null;
  }
}
