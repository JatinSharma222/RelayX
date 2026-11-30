import { db, users, conversations } from "@repo/database";
import { eq, and } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";

export async function createDirectConversation(
  currentUserId: string,
  targetUserId: string
) {
  if (currentUserId === targetUserId) {
    throw new Error("Cannot create a conversation with yourself");
  }

  const [targetUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);

  if (!targetUser) {
    throw new Error("Target user not found");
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
