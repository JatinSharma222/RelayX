import { db, users } from "@repo/database";
import { and, eq, ilike, ne, or, asc } from "drizzle-orm";
import { UpdateProfileSchema } from "@repo/shared";

export async function getPublicUserById(userId: string) {
  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
      bio: users.bio,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return user ?? null;
}

export async function updateUserProfile(
  userId: string,
  input: unknown
) {
  const data = UpdateProfileSchema.parse(input);

  const [updatedUser] = await db
    .update(users)
    .set({
      ...data,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
      bio: users.bio,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
    });

  return updatedUser ?? null;
}

const SEARCH_LIMIT = 10;

// Case-insensitive prefix match on username or display name, excluding the caller.
export async function searchUsers(currentUserId: string, query: string) {
  const escaped = query.replace(/[\\%_]/g, (char) => `\\${char}`);
  const pattern = `${escaped}%`;

  return db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(
      and(
        ne(users.id, currentUserId),
        or(
          ilike(users.username, pattern),
          ilike(users.displayName, pattern)
        )
      )
    )
    .orderBy(asc(users.username))
    .limit(SEARCH_LIMIT);
}
