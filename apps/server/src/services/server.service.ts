import { randomInt } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { channels, db, serverMembers, servers, users } from "@repo/database";
import { CreateServerInputSchema } from "@repo/shared";
import { z } from "zod";

import { publishRoomEvent } from "../lib/redis";
import { HttpError } from "../utils/http-error";

type ServerRole = "OWNER" | "ADMIN" | "MEMBER";

// Unambiguous characters (no 0/O, 1/I/L) so codes are easy to share aloud.
const INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const INVITE_LENGTH = 8;

function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < INVITE_LENGTH; i++) {
    code += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
  }
  return code;
}

const CreateChannelSchema = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .transform((name) => name.replace(/\s+/g, "-"))
    .pipe(
      z
        .string()
        .min(1)
        .max(64)
        .regex(/^[a-z0-9-_]+$/, "Lowercase letters, numbers, dashes and underscores only")
    ),
  topic: z.string().trim().max(512).optional(),
});

const JoinServerSchema = z.object({
  inviteCode: z.string().trim().toUpperCase().length(INVITE_LENGTH),
});

// ---------------------------------------------------------------------------
// Membership helpers
// ---------------------------------------------------------------------------

export async function getMembership(serverId: string, userId: string) {
  const [membership] = await db
    .select({ role: serverMembers.role })
    .from(serverMembers)
    .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, userId)))
    .limit(1);

  return membership ?? null;
}

/** Throws 404 (not 403) for non-members so server ids can't be probed. */
async function requireMembership(serverId: string, userId: string, roles?: ServerRole[]) {
  const membership = await getMembership(serverId, userId);

  if (!membership) {
    throw new HttpError(404, "Server not found");
  }

  if (roles && !roles.includes(membership.role)) {
    throw new HttpError(403, "You don't have permission to do that");
  }

  return membership;
}

// ---------------------------------------------------------------------------
// Servers
// ---------------------------------------------------------------------------

export async function createServer(ownerId: string, input: unknown) {
  const data = CreateServerInputSchema.parse(input);

  const created = await db.transaction(async (tx) => {
    // Retry on the (very unlikely) invite-code collision.
    for (let attempt = 0; attempt < 5; attempt++) {
      const [server] = await tx
        .insert(servers)
        .values({
          id: createId(),
          name: data.name.trim(),
          description: data.description?.trim() || null,
          ownerId,
          inviteCode: generateInviteCode(),
        })
        .onConflictDoNothing({ target: servers.inviteCode })
        .returning();

      if (!server) continue;

      await tx.insert(serverMembers).values({
        id: createId(),
        serverId: server.id,
        userId: ownerId,
        role: "OWNER",
      });

      const [general] = await tx
        .insert(channels)
        .values({ id: createId(), serverId: server.id, name: "general", position: 0 })
        .returning();

      return { ...server, role: "OWNER" as const, channels: general ? [general] : [] };
    }

    throw new Error("Failed to generate a unique invite code");
  });

  await publishRoomEvent({ type: "MEMBER_ADDED", serverId: created.id, payload: { userId: ownerId } });
  return created;
}

export async function getUserServers(userId: string) {
  return db
    .select({
      id: servers.id,
      name: servers.name,
      description: servers.description,
      iconUrl: servers.iconUrl,
      ownerId: servers.ownerId,
      role: serverMembers.role,
      joinedAt: serverMembers.joinedAt,
    })
    .from(serverMembers)
    .innerJoin(servers, eq(servers.id, serverMembers.serverId))
    .where(eq(serverMembers.userId, userId))
    .orderBy(asc(serverMembers.joinedAt));
}

export async function getServerDetail(serverId: string, userId: string) {
  const membership = await requireMembership(serverId, userId);

  const [server] = await db.select().from(servers).where(eq(servers.id, serverId)).limit(1);

  if (!server) {
    throw new HttpError(404, "Server not found");
  }

  const serverChannels = await db
    .select()
    .from(channels)
    .where(eq(channels.serverId, serverId))
    .orderBy(asc(channels.position), asc(channels.createdAt));

  const [memberCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(serverMembers)
    .where(eq(serverMembers.serverId, serverId));

  return {
    ...server,
    // Only owners and admins can see and share the invite code.
    inviteCode: membership.role === "MEMBER" ? null : server.inviteCode,
    role: membership.role,
    memberCount: memberCount?.count ?? 0,
    channels: serverChannels,
  };
}

export async function joinServer(userId: string, input: unknown) {
  const { inviteCode } = JoinServerSchema.parse(input);

  const [server] = await db
    .select({ id: servers.id, name: servers.name })
    .from(servers)
    .where(eq(servers.inviteCode, inviteCode))
    .limit(1);

  if (!server) {
    throw new HttpError(404, "That invite code isn't valid");
  }

  const [inserted] = await db
    .insert(serverMembers)
    .values({ id: createId(), serverId: server.id, userId, role: "MEMBER" })
    .onConflictDoNothing({ target: [serverMembers.serverId, serverMembers.userId] })
    .returning({ id: serverMembers.id });

  if (inserted) {
    await publishRoomEvent({ type: "MEMBER_ADDED", serverId: server.id, payload: { userId } });
  }

  return { server, joined: Boolean(inserted) };
}

export async function leaveServer(serverId: string, userId: string) {
  const membership = await requireMembership(serverId, userId);

  if (membership.role === "OWNER") {
    throw new HttpError(400, "Owners can't leave their own server");
  }

  await db
    .delete(serverMembers)
    .where(and(eq(serverMembers.serverId, serverId), eq(serverMembers.userId, userId)));

  // Stops delivery to every socket the user still has open.
  await publishRoomEvent({ type: "MEMBER_REMOVED", serverId, payload: { userId } });
}

export async function getServerMembers(serverId: string, userId: string) {
  await requireMembership(serverId, userId);

  return db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
      role: serverMembers.role,
      nickname: serverMembers.nickname,
      joinedAt: serverMembers.joinedAt,
    })
    .from(serverMembers)
    .innerJoin(users, eq(users.id, serverMembers.userId))
    .where(eq(serverMembers.serverId, serverId))
    .orderBy(asc(users.displayName));
}

/** Owner only. Members, channels and their messages are removed by FK cascades. */
export async function deleteServer(serverId: string, userId: string) {
  await requireMembership(serverId, userId, ["OWNER"]);

  const serverChannels = await db
    .select({ id: channels.id })
    .from(channels)
    .where(eq(channels.serverId, serverId));

  await db.delete(servers).where(eq(servers.id, serverId));

  await publishRoomEvent({
    type: "SERVER_DELETED",
    serverId,
    payload: { channelIds: serverChannels.map((channel) => channel.id) },
  });
}

// ---------------------------------------------------------------------------
// Channels
// ---------------------------------------------------------------------------

/** Owners and admins. The channel's messages are removed by FK cascade. */
export async function deleteChannel(serverId: string, channelId: string, userId: string) {
  await requireMembership(serverId, userId, ["OWNER", "ADMIN"]);

  const [deleted] = await db
    .delete(channels)
    .where(and(eq(channels.id, channelId), eq(channels.serverId, serverId)))
    .returning({ id: channels.id });

  if (!deleted) {
    throw new HttpError(404, "Channel not found");
  }

  await publishRoomEvent({ type: "CHANNEL_DELETED", serverId, payload: { channelId } });
}

export async function createChannel(serverId: string, userId: string, input: unknown) {
  await requireMembership(serverId, userId, ["OWNER", "ADMIN"]);
  const data = CreateChannelSchema.parse(input);

  const [existing] = await db
    .select({ id: channels.id })
    .from(channels)
    .where(and(eq(channels.serverId, serverId), eq(channels.name, data.name)))
    .limit(1);

  if (existing) {
    throw new HttpError(409, `#${data.name} already exists`);
  }

  const [last] = await db
    .select({ max: sql<number | null>`max(${channels.position})` })
    .from(channels)
    .where(eq(channels.serverId, serverId));

  const [channel] = await db
    .insert(channels)
    .values({
      id: createId(),
      serverId,
      name: data.name,
      topic: data.topic || null,
      position: (last?.max ?? -1) + 1,
    })
    .returning();

  if (!channel) throw new Error("Failed to create channel");

  await publishRoomEvent({ type: "CHANNEL_CREATED", serverId, payload: { channel } });
  return channel;
}

/** The channel's server, if the user is a member of it; otherwise null. */
export async function getAccessibleChannel(channelId: string, userId: string) {
  const [row] = await db
    .select({ id: channels.id, serverId: channels.serverId })
    .from(channels)
    .innerJoin(
      serverMembers,
      and(eq(serverMembers.serverId, channels.serverId), eq(serverMembers.userId, userId))
    )
    .where(eq(channels.id, channelId))
    .limit(1);

  return row ?? null;
}
