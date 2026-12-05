import { HttpError } from "../utils/http-error";
import { db, users } from "@repo/database";
import { RegisterInputSchema, LoginInputSchema } from "@repo/shared";
import { hashPassword, verifyPassword } from "../utils/password";
import { createId } from "@paralleldrive/cuid2";
import { eq, or } from "drizzle-orm";

export async function registerUser(input: unknown) {
  // 1. Validate incoming registration data
  const data = RegisterInputSchema.parse(input);

  // 2. Check if username or email already exists
  const existingUser = await db
    .select({ id: users.id })
    .from(users)
    .where(
      or(
        eq(users.username, data.username),
        eq(users.email, data.email)
      )
    )
    .limit(1);

  if (existingUser.length > 0) {
    throw new HttpError(409, "Username or email already exists");
  }

  // 3. Hash the password
  const passwordHash = await hashPassword(data.password);

  // 4. Insert the new user
  const [newUser] = await db
    .insert(users)
    .values({
      id: createId(),
      username: data.username,
      email: data.email,
      passwordHash,
      displayName: data.displayName ?? data.username,
    })
    .returning({
      id: users.id,
      username: users.username,
      email: users.email,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
      createdAt: users.createdAt,
    });

  if (!newUser) {
    throw new Error("Failed to create user");
  }

  return newUser;
}

export async function loginUser(input: unknown) {

  const data = LoginInputSchema.parse(input);

  const [user] = await db
    .select()
    .from(users)
    .where(
      or(
        eq(users.username, data.emailOrUsername),
        eq(users.email, data.emailOrUsername)
      )
    )
    .limit(1);

  if (!user) {
    throw new HttpError(401, "Invalid credentials");
  }

  const isPasswordValid = await verifyPassword(
    data.password,
    user.passwordHash
  );

  if (!isPasswordValid) {
    throw new HttpError(401, "Invalid credentials");
  }

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    createdAt: user.createdAt,
  };
}

export async function getUserById(userId: string) {
  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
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
