import { randomInt } from "node:crypto";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";
import { channels, db, serverMembers, servers, users } from "@repo/database";
import {
  can,
  CreateServerInputSchema,
  kickableRoles,
  type ServerPermission,
  type ServerRole,
} from "@repo/shared";
import { z } from "zod";

import { publishRoomEvent } from "../lib/redis";
import { HttpError } from "../utils/http-error";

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

const UpdateChannelSchema = CreateChannelSchema.partial().refine(
  (data) => data.name !== undefined || data.topic !== undefined,
  "Nothing to change"
);

const UpdateMemberSchema = z.object({ role: z.enum(["ADMIN", "MEMBER"]) });

const TransferOwnershipSchema = z.object({ userId: z.string().min(1) });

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

function forbidden(): HttpError {
  return new HttpError(403, "You don't have permission to do that");
}

/** Throws 404 (not 403) for non-members so server ids can't be probed. */
async function requireMembership(serverId: string, userId: string, permission?: ServerPermission) {
  const membership = await getMembership(serverId, userId);

  if (!membership) {
    throw new HttpError(404, "Server not found");
  }

  if (permission && !can(membership.role, permission)) throw forbidden();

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
    inviteCode: can(membership.role, "MANAGE_INVITES") ? server.inviteCode : null,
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
  await requireMembership(serverId, userId);

  // Checked by the delete itself, in case they are made the owner meanwhile.
  const [left] = await db
    .delete(serverMembers)
    .where(and(...memberIs(serverId, userId), ne(serverMembers.role, "OWNER")))
    .returning({ id: serverMembers.id });

  if (!left) {
    throw new HttpError(400, "Owners can't leave their own server. Transfer ownership first.");
  }

  // Stops delivery to every socket the user still has open.
  await publishRoomEvent({ type: "MEMBER_REMOVED", serverId, payload: { userId, kicked: false } });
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

// ---------------------------------------------------------------------------
// Moderation
// ---------------------------------------------------------------------------

const memberIs = (serverId: string, userId: string) => [
  eq(serverMembers.serverId, serverId),
  eq(serverMembers.userId, userId),
];

/** A fresh invite code; the old one stops working. */
async function replaceInviteCode(tx: Pick<typeof db, "update">, serverId: string): Promise<string> {
  const inviteCode = generateInviteCode();
  await tx.update(servers).set({ inviteCode, updatedAt: sql`now()` }).where(eq(servers.id, serverId));
  return inviteCode;
}

export async function resetInviteCode(serverId: string, userId: string) {
  await requireMembership(serverId, userId, "MANAGE_INVITES");
  return { inviteCode: await replaceInviteCode(db, serverId) };
}

/**
 * Removes someone with a lower role. They could rejoin with the invite code
 * they used, so `resetInvite` replaces it in the same step.
 */
export async function kickMember(serverId: string, targetId: string, userId: string, resetInvite: boolean) {
  const { role } = await requireMembership(serverId, userId);
  const kickable = kickableRoles(role);
  if (kickable.length === 0) throw forbidden();

  await db.transaction(async (tx) => {
    // The role is part of the delete, in case they are promoted meanwhile.
    const [removed] = await tx
      .delete(serverMembers)
      .where(and(...memberIs(serverId, targetId), inArray(serverMembers.role, kickable)))
      .returning({ id: serverMembers.id });

    if (!removed) {
      if (await getMembership(serverId, targetId)) throw forbidden();
      throw new HttpError(404, "They're not in this server");
    }

    if (resetInvite) await replaceInviteCode(tx, serverId);
  });

  await publishRoomEvent({ type: "MEMBER_REMOVED", serverId, payload: { userId: targetId, kicked: true } });
}

/** Promotes to admin or back to member. Ownership only changes by transfer. */
export async function updateMember(serverId: string, targetId: string, userId: string, input: unknown) {
  await requireMembership(serverId, userId, "MANAGE_ROLES");
  const { role } = UpdateMemberSchema.parse(input);

  const [updated] = await db
    .update(serverMembers)
    .set({ role })
    .where(and(...memberIs(serverId, targetId), ne(serverMembers.role, "OWNER")))
    .returning({ role: serverMembers.role });

  if (!updated) {
    if (await getMembership(serverId, targetId)) {
      throw new HttpError(400, "Transfer ownership to change the owner's role");
    }
    throw new HttpError(404, "They're not in this server");
  }

  await publishRoomEvent({ type: "MEMBER_UPDATED", serverId, payload: { userId: targetId, role } });
}

/** Makes another member the owner; the previous owner becomes an admin. */
export async function transferOwnership(serverId: string, userId: string, input: unknown) {
  await requireMembership(serverId, userId, "MANAGE_ROLES");
  const { userId: targetId } = TransferOwnershipSchema.parse(input);
  if (targetId === userId) throw new HttpError(400, "You already own this server");

  await db.transaction(async (tx) => {
    // Locks the server, so of two transfers at once only the first goes through.
    const [server] = await tx
      .update(servers)
      .set({ ownerId: targetId, updatedAt: sql`now()` })
      .where(and(eq(servers.id, serverId), eq(servers.ownerId, userId)))
      .returning({ id: servers.id });
    if (!server) throw forbidden();

    const [promoted] = await tx
      .update(serverMembers)
      .set({ role: "OWNER" })
      .where(and(...memberIs(serverId, targetId)))
      .returning({ id: serverMembers.id });
    if (!promoted) throw new HttpError(404, "They're not in this server");

    await tx
      .update(serverMembers)
      .set({ role: "ADMIN" })
      .where(and(...memberIs(serverId, userId)));
  });

  await publishRoomEvent({ type: "MEMBER_UPDATED", serverId, payload: { userId: targetId, role: "OWNER" } });
  await publishRoomEvent({ type: "MEMBER_UPDATED", serverId, payload: { userId, role: "ADMIN" } });
}

/** Owner only. Members, channels and their messages are removed by FK cascades. */
export async function deleteServer(serverId: string, userId: string) {
  await requireMembership(serverId, userId, "DELETE_SERVER");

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
  await requireMembership(serverId, userId, "MANAGE_CHANNELS");

  const [deleted] = await db
    .delete(channels)
    .where(and(eq(channels.id, channelId), eq(channels.serverId, serverId)))
    .returning({ id: channels.id });

  if (!deleted) {
    throw new HttpError(404, "Channel not found");
  }

  await publishRoomEvent({ type: "CHANNEL_DELETED", serverId, payload: { channelId } });
}

async function requireFreeName(serverId: string, name: string, exceptChannelId?: string) {
  const [existing] = await db
    .select({ id: channels.id })
    .from(channels)
    .where(
      and(
        eq(channels.serverId, serverId),
        eq(channels.name, name),
        exceptChannelId ? ne(channels.id, exceptChannelId) : undefined
      )
    )
    .limit(1);

  if (existing) {
    throw new HttpError(409, `#${name} already exists`);
  }
}

/** Renames a channel and/or changes its topic (an empty topic clears it). */
export async function updateChannel(serverId: string, channelId: string, userId: string, input: unknown) {
  await requireMembership(serverId, userId, "MANAGE_CHANNELS");
  const data = UpdateChannelSchema.parse(input);

  if (data.name !== undefined) await requireFreeName(serverId, data.name, channelId);

  const [channel] = await db
    .update(channels)
    .set({
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.topic !== undefined ? { topic: data.topic || null } : {}),
      updatedAt: sql`now()`,
    })
    .where(and(eq(channels.id, channelId), eq(channels.serverId, serverId)))
    .returning();

  if (!channel) {
    throw new HttpError(404, "Channel not found");
  }

  await publishRoomEvent({ type: "CHANNEL_UPDATED", serverId, payload: { channel } });
  return channel;
}

export async function createChannel(serverId: string, userId: string, input: unknown) {
  await requireMembership(serverId, userId, "MANAGE_CHANNELS");
  const data = CreateChannelSchema.parse(input);

  await requireFreeName(serverId, data.name);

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
