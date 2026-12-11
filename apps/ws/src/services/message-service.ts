import { db, messages, messagePins, messageReactions } from '@repo/database';
import { createId } from '@paralleldrive/cuid2';
import { and, asc, countDistinct, eq, inArray, lt, desc, or, isNull, sql } from 'drizzle-orm';

import {
  Limits,
  type MessageReaction,
  type ReplyPreview,
  type RoomType,
  type ThreadSummary,
  type UserId,
} from '@repo/shared';

type CreateMessageInput = {
  senderId: UserId;
  roomId: string;
  roomType: RoomType;
  clientTempId: string;
  content: string;
  replyToId?: string;
};

/** Reply previews carry at most this much of the original. */
const REPLY_PREVIEW_LENGTH = 200;

/** People listed on a thread summary (the UI shows four). */
const THREAD_SENDERS = 5;

export type StoredMessage = typeof messages.$inferSelect;

export type MessageMutationResult =
  | { ok: true; message: StoredMessage; roomId: string; roomType: RoomType }
  | { ok: false; code: 'NOT_FOUND' | 'FORBIDDEN' };

function roomOf(message: StoredMessage): { roomId: string; roomType: RoomType } {
  return message.channelId
    ? { roomId: message.channelId, roomType: 'CHANNEL' }
    : { roomId: message.conversationId!, roomType: 'CONVERSATION' };
}

type GetMessageHistoryInput = {
  roomId: string;
  roomType: RoomType;
  limit: number;
  before?: string;
  /** Only the replies in this thread. */
  threadRootId?: string;
};

export class MessageService {
  public async createMessage(input: CreateMessageInput) {
    const messageId = createId();

    let channelId: string | null = null;
    let conversationId: string | null = null;

    // Determine the message destination
    if (input.roomType === 'CHANNEL') {
      channelId = input.roomId;
    } else {
      conversationId = input.roomId;
    }

    // A reply must point at a message in the same room; otherwise it's sent as a plain message.
    let replyToId: string | null = null;
    let threadRootId: string | null = null;
    if (input.replyToId) {
      const [target] = await db
        .select({ id: messages.id, threadRootId: messages.threadRootId })
        .from(messages)
        .where(
          and(
            eq(messages.id, input.replyToId),
            channelId ? eq(messages.channelId, channelId) : eq(messages.conversationId, conversationId!)
          )
        )
        .limit(1);
      if (target) {
        replyToId = target.id;
        threadRootId = target.threadRootId ?? target.id;
      }
    }

    // Attempt to insert a new message
    const [insertedMessage] = await db
      .insert(messages)
      .values({
        id: messageId,
        senderId: input.senderId,
        channelId,
        conversationId,
        content: input.content,
        clientTempId: input.clientTempId,
        replyToId,
        threadRootId,
      })
      .onConflictDoNothing({
        target: [messages.senderId, messages.clientTempId],
      })
      .returning();

    // New message successfully inserted
    if (insertedMessage) {
      return {
        message: await this.withReplyPreview(insertedMessage),
        isDuplicate: false,
      };
    }

    // Message already exists: retrieve the original
    const [existingMessage] = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.senderId, input.senderId),
          eq(messages.clientTempId, input.clientTempId)
        )
      );
    if (!existingMessage) {
      throw new Error('Unable to create or retrieve message');
    }
    const isSameMessage =
      existingMessage.content === input.content &&
      existingMessage.channelId === channelId &&
      existingMessage.conversationId === conversationId;

    if (!isSameMessage) {
      throw new Error(
        'Idempotency key reused with different message data'
      );
    }

    return {
      message: await this.withReplyPreview(existingMessage),
      isDuplicate: true,
    };

  }
  public async getMessage(messageId: string): Promise<StoredMessage | null> {
    const [message] = await db
      .select()
      .from(messages)
      .where(and(eq(messages.id, messageId), isNull(messages.deletedAt)))
      .limit(1);
    return message ?? null;
  }

  /** Only the sender may edit, and only live messages. */
  public async editMessage(
    userId: UserId,
    messageId: string,
    content: string
  ): Promise<MessageMutationResult> {
    const existing = await this.getMessage(messageId);
    if (!existing) return { ok: false, code: 'NOT_FOUND' };
    if (existing.senderId !== userId) return { ok: false, code: 'FORBIDDEN' };

    if (existing.content === content) {
      return { ok: true, message: existing, ...roomOf(existing) };
    }

    const [updated] = await db
      .update(messages)
      .set({ content, isEdited: true, updatedAt: sql`now()` })
      .where(and(eq(messages.id, messageId), isNull(messages.deletedAt)))
      .returning();

    if (!updated) return { ok: false, code: 'NOT_FOUND' };
    return { ok: true, message: updated, ...roomOf(updated) };
  }

  /**
   * Soft-deletes a message. `canModerate` lets channel owners/admins remove
   * other people's messages; the caller decides it.
   */
  public async deleteMessage(
    userId: UserId,
    messageId: string,
    canModerate: (message: StoredMessage) => Promise<boolean>
  ): Promise<MessageMutationResult> {
    const existing = await this.getMessage(messageId);
    if (!existing) return { ok: false, code: 'NOT_FOUND' };
    if (existing.senderId !== userId && !(await canModerate(existing))) {
      return { ok: false, code: 'FORBIDDEN' };
    }

    const [deleted] = await db
      .update(messages)
      .set({ content: '', deletedAt: sql`now()`, updatedAt: sql`now()` })
      .where(and(eq(messages.id, messageId), isNull(messages.deletedAt)))
      .returning();

    if (!deleted) return { ok: false, code: 'NOT_FOUND' };
    return { ok: true, message: deleted, ...roomOf(deleted) };
  }

  /**
   * Adds or removes the user's reaction. Returns whether anything changed
   * (false for no-ops and for new emojis past the per-message limit).
   */
  public async setReaction(
    userId: UserId,
    message: StoredMessage,
    emoji: string,
    active: boolean
  ): Promise<boolean> {
    if (!active) {
      const removed = await db
        .delete(messageReactions)
        .where(
          and(
            eq(messageReactions.messageId, message.id),
            eq(messageReactions.userId, userId),
            eq(messageReactions.emoji, emoji)
          )
        )
        .returning({ emoji: messageReactions.emoji });
      return removed.length > 0;
    }

    // A new emoji is only allowed while the message has room for it.
    const [{ distinct = 0, hasEmoji = false } = {}] = await db
      .select({
        distinct: countDistinct(messageReactions.emoji),
        hasEmoji: sql<boolean>`bool_or(${messageReactions.emoji} = ${emoji})`,
      })
      .from(messageReactions)
      .where(eq(messageReactions.messageId, message.id));

    if (!hasEmoji && distinct >= Limits.REACTIONS_PER_MESSAGE_MAX) return false;

    const inserted = await db
      .insert(messageReactions)
      .values({ messageId: message.id, userId, emoji })
      .onConflictDoNothing()
      .returning({ emoji: messageReactions.emoji });
    return inserted.length > 0;
  }

  /** Pins or unpins a message for its room. Returns whether anything changed. */
  public async setPin(userId: UserId, message: StoredMessage, pinned: boolean): Promise<boolean> {
    if (!pinned) {
      const removed = await db
        .delete(messagePins)
        .where(eq(messagePins.messageId, message.id))
        .returning({ id: messagePins.messageId });
      return removed.length > 0;
    }
    const inserted = await db
      .insert(messagePins)
      .values({ messageId: message.id, pinnedBy: userId })
      .onConflictDoNothing()
      .returning({ id: messagePins.messageId });
    return inserted.length > 0;
  }

  /** Pinned, live messages of a room, most recently pinned first. */
  public async getPinnedMessages(roomType: RoomType, roomId: string) {
    const roomCondition = roomType === 'CHANNEL' ? eq(messages.channelId, roomId) : eq(messages.conversationId, roomId);
    const rows = await db
      .select({ message: messages, pinnedBy: messagePins.pinnedBy, pinnedAt: messagePins.pinnedAt })
      .from(messagePins)
      .innerJoin(messages, eq(messages.id, messagePins.messageId))
      .where(and(roomCondition, isNull(messages.deletedAt)))
      .orderBy(desc(messagePins.pinnedAt))
      .limit(100);
    return rows.map((row) => ({ ...row.message, pinned: true, pinnedBy: row.pinnedBy, pinnedAt: row.pinnedAt }));
  }

  /** Short previews of the given messages (deleted ones are flagged, not dropped). */
  public async getReplyPreviews(messageIds: string[]): Promise<Map<string, ReplyPreview>> {
    const previews = new Map<string, ReplyPreview>();
    if (messageIds.length === 0) return previews;

    const rows = await db
      .select({
        id: messages.id,
        senderId: messages.senderId,
        content: sql<string>`left(${messages.content}, ${REPLY_PREVIEW_LENGTH})`,
        deletedAt: messages.deletedAt,
      })
      .from(messages)
      .where(inArray(messages.id, messageIds));

    for (const row of rows) {
      previews.set(row.id, {
        id: row.id,
        senderId: row.senderId,
        content: row.deletedAt ? '' : row.content,
        deleted: row.deletedAt !== null,
      });
    }
    return previews;
  }

  private async withReplyPreview<T extends StoredMessage>(message: T): Promise<T & { replyTo: ReplyPreview | null }> {
    if (!message.replyToId) return { ...message, replyTo: null };
    const previews = await this.getReplyPreviews([message.replyToId]);
    return { ...message, replyTo: previews.get(message.replyToId) ?? null };
  }

  /** Reactions for a set of messages, grouped by emoji in first-used order. */
  public async getReactions(messageIds: string[]): Promise<Map<string, MessageReaction[]>> {
    const byMessage = new Map<string, MessageReaction[]>();
    if (messageIds.length === 0) return byMessage;

    const rows = await db
      .select({
        messageId: messageReactions.messageId,
        userId: messageReactions.userId,
        emoji: messageReactions.emoji,
      })
      .from(messageReactions)
      .where(inArray(messageReactions.messageId, messageIds))
      .orderBy(asc(messageReactions.createdAt));

    for (const row of rows) {
      const reactions = byMessage.get(row.messageId) ?? [];
      const existing = reactions.find((r) => r.emoji === row.emoji);
      if (existing) existing.userIds.push(row.userId);
      else reactions.push({ emoji: row.emoji, userIds: [row.userId] });
      byMessage.set(row.messageId, reactions);
    }

    return byMessage;
  }

  /** Replies per thread; threads without any are left out. */
  public async getThreadSummaries(rootIds: string[]): Promise<Map<string, ThreadSummary>> {
    const summaries = new Map<string, ThreadSummary>();
    if (rootIds.length === 0) return summaries;

    const rows = await db
      .select({
        rootId: messages.threadRootId,
        senderId: messages.senderId,
        count: sql<number>`count(*)::int`,
        lastAt: sql`max(${messages.createdAt})`.mapWith(messages.createdAt),
      })
      .from(messages)
      .where(and(inArray(messages.threadRootId, rootIds), isNull(messages.deletedAt)))
      .groupBy(messages.threadRootId, messages.senderId)
      .orderBy(sql`min(${messages.createdAt})`);

    for (const row of rows) {
      const lastAt = row.lastAt.toISOString();
      const summary = summaries.get(row.rootId!);
      if (!summary) {
        summaries.set(row.rootId!, { count: row.count, lastAt, senderIds: [row.senderId] });
        continue;
      }
      summary.count += row.count;
      if (lastAt > summary.lastAt) summary.lastAt = lastAt;
      if (summary.senderIds.length < THREAD_SENDERS) summary.senderIds.push(row.senderId);
    }
    return summaries;
  }

  public async getThreadSummary(rootId: string): Promise<ThreadSummary | null> {
    return (await this.getThreadSummaries([rootId])).get(rootId) ?? null;
  }

  /** A thread's first message, and a page of its replies like `getMessageHistory`. */
  public async getThread(input: GetMessageHistoryInput & { threadRootId: string }) {
    const [[root], replies] = await Promise.all([
      db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.id, input.threadRootId),
            input.roomType === 'CHANNEL'
              ? eq(messages.channelId, input.roomId)
              : eq(messages.conversationId, input.roomId),
            isNull(messages.deletedAt)
          )
        ),
      this.getMessageHistory(input),
    ]);
    // The first message may have been deleted while its replies remain.
    const [detailedRoot = null] = root ? await this.withDetails([root]) : [];
    return { ...replies, root: detailedRoot };
  }

  /** Adds what clients show around a message: reactions, the quoted message, its pin and thread. */
  private async withDetails(rows: StoredMessage[]) {
    const ids = rows.map((m) => m.id);
    const replyIds = [...new Set(rows.flatMap((m) => (m.replyToId ? [m.replyToId] : [])))];
    const [reactions, replies, pins, threads] = await Promise.all([
      this.getReactions(ids),
      this.getReplyPreviews(replyIds),
      ids.length
        ? db.select({ id: messagePins.messageId }).from(messagePins).where(inArray(messagePins.messageId, ids))
        : Promise.resolve([]),
      this.getThreadSummaries(rows.filter((m) => !m.threadRootId).map((m) => m.id)),
    ]);
    const pinnedIds = new Set(pins.map((p) => p.id));
    return rows.map((m) => ({
      ...m,
      reactions: reactions.get(m.id) ?? [],
      replyTo: m.replyToId ? (replies.get(m.replyToId) ?? null) : null,
      thread: threads.get(m.id) ?? null,
      pinned: pinnedIds.has(m.id),
    }));
  }

  public async getMessageHistory(input: GetMessageHistoryInput) {
    const limit = Math.min(Math.max(input.limit || 50, 1), 100);
    let roomCondition;

    if (input.roomType === 'CHANNEL') {
      roomCondition = eq(messages.channelId, input.roomId);
    } else {
      roomCondition = eq(messages.conversationId, input.roomId);
    }
    let cursorMessage;

    if (input.before) {
      [cursorMessage] = await db
        .select({
          id: messages.id,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(
          and(
            roomCondition,
            eq(messages.id, input.before)
          )
        );

      if (!cursorMessage) {
        throw new Error('Cursor message not found in this room');
      }
    }
    const cursorCondition = cursorMessage
      ? or(
        lt(messages.createdAt, cursorMessage.createdAt),
        and(
          eq(messages.createdAt, cursorMessage.createdAt),
          lt(messages.id, cursorMessage.id)
        )
      )
      : undefined;
    const rows = await db
      .select()
      .from(messages)
      .where(
        and(
          roomCondition,
          input.threadRootId ? eq(messages.threadRootId, input.threadRootId) : undefined,
          isNull(messages.deletedAt),
          cursorCondition
        )
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(limit + 1);
    const hasMore = rows.length > limit;

    const chronologicalMessages = await this.withDetails(rows.slice(0, limit).reverse());
    const nextCursor =
      chronologicalMessages.length > 0
        ? chronologicalMessages[0]!.id
        : null;
    return {
      roomId: input.roomId,
      roomType: input.roomType,
      messages: chronologicalMessages,
      hasMore,
      nextCursor,
    };
  }
}
