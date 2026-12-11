import { db, channels, serverMembers, conversations } from "@repo/database";
import { and, eq, exists, inArray, ne, or, sql } from "drizzle-orm";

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

  /** The user's role in the server that owns the channel, or null if not a member. */
  public async getChannelRole(
    userId: UserId,
    channelId: string
  ): Promise<"OWNER" | "ADMIN" | "MEMBER" | null> {
    const [row] = await db
      .select({ role: serverMembers.role })
      .from(channels)
      .innerJoin(
        serverMembers,
        and(eq(serverMembers.serverId, channels.serverId), eq(serverMembers.userId, userId))
      )
      .where(eq(channels.id, channelId))
      .limit(1);

    return row?.role ?? null;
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

  // Every server the user belongs to, and every channel in them.
  public async getUserServerRooms(
    userId: UserId
  ): Promise<{ serverIds: string[]; channelIds: string[] }> {
    const rows = await db
      .select({ serverId: serverMembers.serverId, channelId: channels.id })
      .from(serverMembers)
      .leftJoin(channels, eq(channels.serverId, serverMembers.serverId))
      .where(eq(serverMembers.userId, userId));

    return {
      serverIds: [...new Set(rows.map((row) => row.serverId))],
      channelIds: rows.flatMap((row) => (row.channelId ? [row.channelId] : [])),
    };
  }

  // People who share at least one server with the user (capped).
  public async getServerPeerIds(userId: UserId, limit = 500): Promise<UserId[]> {
    const myServers = db
      .select({ serverId: serverMembers.serverId })
      .from(serverMembers)
      .where(eq(serverMembers.userId, userId));

    const rows = await db
      .selectDistinct({ userId: serverMembers.userId })
      .from(serverMembers)
      .where(and(inArray(serverMembers.serverId, myServers), ne(serverMembers.userId, userId)))
      .limit(limit);

    return rows.map((row) => row.userId);
  }

  // Everyone allowed to see the user's presence: server co-members and DM partners.
  public async getPresenceAudience(
    userId: UserId
  ): Promise<{ serverIds: string[]; peerIds: UserId[] }> {
    const [memberships, userConversations] = await Promise.all([
      db
        .select({ serverId: serverMembers.serverId })
        .from(serverMembers)
        .where(eq(serverMembers.userId, userId)),
      this.getUserConversations(userId),
    ]);

    return {
      serverIds: memberships.map((row) => row.serverId),
      peerIds: userConversations.map(({ peerId }) => peerId),
    };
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
