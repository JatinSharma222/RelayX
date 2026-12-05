import { db, channels, serverMembers, conversations } from "@repo/database";
import { and, eq, exists, or, sql } from "drizzle-orm";

import type { UserId } from "@repo/shared";

export class RoomAuthorizationService {
  public async canAccessChannel(
    userId: UserId,
    channelId: string
  ): Promise<boolean> {
    const membershipQuery = db
      .select({ one: sql`1` })
      .from(serverMembers)
      .where(
        and(
          eq(serverMembers.serverId, channels.serverId),
          eq(serverMembers.userId, userId)
        )
      );

    const result = await db
      .select({
        hasAccess: exists(membershipQuery).mapWith(Boolean),
      })
      .from(channels)
      .where(eq(channels.id, channelId));

    return result[0]?.hasAccess ?? false;
  }

  // Returns both participant ids, or null if the conversation doesn't exist.
  public async getConversationParticipants(
    conversationId: string
  ): Promise<[UserId, UserId] | null> {
    const [conversation] = await db
      .select({
        userOneId: conversations.userOneId,
        userTwoId: conversations.userTwoId,
      })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);

    return conversation
      ? [conversation.userOneId, conversation.userTwoId]
      : null;
  }

  // Every DM the user belongs to, with the other participant's id.
  public async getUserConversations(
    userId: UserId
  ): Promise<{ conversationId: string; peerId: UserId }[]> {
    const rows = await db
      .select({
        conversationId: conversations.id,
        userOneId: conversations.userOneId,
        userTwoId: conversations.userTwoId,
      })
      .from(conversations)
      .where(
        or(
          eq(conversations.userOneId, userId),
          eq(conversations.userTwoId, userId)
        )
      );

    return rows.map((row) => ({
      conversationId: row.conversationId,
      peerId: row.userOneId === userId ? row.userTwoId : row.userOneId,
    }));
  }

  public async canAccessConversation(
    userId: UserId,
    conversationId: string
  ): Promise<boolean> {
    const result = await db
      .select({
        hasAccess: sql<boolean>`
        ${conversations.userOneId} = ${userId}
        OR
        ${conversations.userTwoId} = ${userId}
      `,
      })
      .from(conversations)
      .where(eq(conversations.id, conversationId));

    return result[0]?.hasAccess ?? false;
  }
}
