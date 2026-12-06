import { HttpError } from "../utils/http-error";
import { db, users, conversations, messages } from "@repo/database";
import { eq, and, or, sql } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { alias } from "drizzle-orm/pg-core";

export async function createDirectConversation(
  currentUserId: string,
  targetUserId: string
) {
  if (currentUserId === targetUserId) {
    throw new HttpError(400, "Cannot create a conversation with yourself");
  }

  const [targetUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);

  if (!targetUser) {
    throw new HttpError(404, "Target user not found");
  }

  const userOneId =
    currentUserId < targetUserId ? currentUserId : targetUserId;

  const userTwoId =
    currentUserId < targetUserId ? targetUserId : currentUserId;

  const [existingConversation] = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.userOneId, userOneId),
        eq(conversations.userTwoId, userTwoId)
      )
    )
    .limit(1);

  if (existingConversation) {
    return {
      conversation: existingConversation,
      created: false,
    };
  }

  const [newConversation] = await db
    .insert(conversations)
    .values({
      id: createId(),
      userOneId,
      userTwoId,
    })
    .onConflictDoNothing({
      target: [
        conversations.userOneId,
        conversations.userTwoId,
      ],
    })
    .returning();

  if (newConversation) {
    return {
      conversation: newConversation,
      created: true,
    };
  }

  const [retrievedConversation] = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.userOneId, userOneId),
        eq(conversations.userTwoId, userTwoId)
      )
    )
    .limit(1);

  if (!retrievedConversation) {
    throw new Error("Failed to create or retrieve conversation");
  }

  return {
    conversation: retrievedConversation,
    created: false,
  };
}

export async function getUserConversations(userId: string) {
  const participant = alias(users, "participant");

  const userConversations = await db
    .select({
      id: conversations.id,
      createdAt: conversations.createdAt,
      updatedAt: conversations.updatedAt,

      participant: {
        id: participant.id,
        username: participant.username,
        displayName: participant.displayName,
        avatarUrl: participant.avatarUrl,
        bio: participant.bio,
      },

      lastMessage: sql<{
        content: string;
        senderId: string;
        createdAt: string;
      } | null>`
        (
          SELECT json_build_object(
            'content', ${messages.content},
            'senderId', ${messages.senderId},
            'createdAt', ${messages.createdAt}
          )
          FROM ${messages}
          WHERE ${messages.conversationId} = ${conversations.id}
            AND ${messages.deletedAt} IS NULL
          ORDER BY ${messages.createdAt} DESC, ${messages.id} DESC
          LIMIT 1
        )
      `,
    })
    .from(conversations)
    .innerJoin(
      participant,
      sql`
        ${participant.id} = CASE
          WHEN ${conversations.userOneId} = ${userId}
          THEN ${conversations.userTwoId}
          ELSE ${conversations.userOneId}
        END
      `
    )
    .where(
      or(
        eq(conversations.userOneId, userId),
        eq(conversations.userTwoId, userId)
      )
    )
    .orderBy(sql`${conversations.updatedAt} DESC`);

  return userConversations;
}

export async function isConversationParticipant(
  conversationId: string,
  userId: string
): Promise<boolean> {
  const [conversation] = await db
    .select({
      id: conversations.id,
    })
    .from(conversations)
    .where(
      and(
        eq(conversations.id, conversationId),
        or(
          eq(conversations.userOneId, userId),
          eq(conversations.userTwoId, userId)
        )
      )
    )
    .limit(1);

  return !!conversation;
}
