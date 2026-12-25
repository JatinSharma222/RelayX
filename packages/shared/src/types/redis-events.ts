import { z } from "zod";
import { ChannelSchema } from "./channel.ts";
import { MessageSchema, ThreadSummarySchema } from "./message.ts";
import { PresenceStatusSchema } from "./presence.ts";
import { ServerRoleSchema } from "./server.ts";

const RedisMessageSchema = MessageSchema.extend({
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  deletedAt: z.coerce.date().nullable().optional(),
});

const RoomTypeSchema = z.enum(["CHANNEL", "CONVERSATION"]);

/** Pub/sub channel every gateway subscribes to. */
export const ROOM_EVENTS_CHANNEL = "relayx:room-events";

export const RedisMessageNewEventSchema = z.object({
  type: z.literal("MESSAGE_NEW"),
  roomId: z.string().min(1),
  roomType: RoomTypeSchema,
  // For conversations: both participants, so every instance can deliver
  // to sockets that haven't joined the room yet (e.g. a brand-new DM).
  participantIds: z.array(z.string().min(1)).optional(),
  payload: z.object({
    message: RedisMessageSchema,
    clientTempId: z.string().min(1),
    // Replies only: their thread, including this reply.
    thread: ThreadSummarySchema.optional(),
  }),
});

// Delivered to the reader's own sockets and, in a conversation, to the
// other participant's — never to a whole channel.
export const RedisReadUpdateEventSchema = z.object({
  type: z.literal("READ_UPDATE"),
  roomId: z.string().min(1),
  roomType: RoomTypeSchema,
  recipientIds: z.array(z.string().min(1)),
  payload: z.object({
    userId: z.string().min(1),
    lastReadMessageId: z.string().min(1),
    lastReadAt: z.string().min(1),
    markedUnread: z.boolean().optional(),
  }),
});

// An edited message (full row, so clients can replace their copy).
export const RedisMessageUpdatedEventSchema = z.object({
  type: z.literal("MESSAGE_UPDATED"),
  roomId: z.string().min(1),
  roomType: RoomTypeSchema,
  payload: z.object({ message: RedisMessageSchema }),
});

export const RedisMessageDeletedEventSchema = z.object({
  type: z.literal("MESSAGE_DELETED"),
  roomId: z.string().min(1),
  roomType: RoomTypeSchema,
  payload: z.object({
    messageId: z.string().min(1),
    // Replies only: their thread and what's left of it (null: no replies).
    threadRootId: z.string().min(1).optional(),
    thread: ThreadSummarySchema.nullable().optional(),
  }),
});

export const RedisReactionUpdateEventSchema = z.object({
  type: z.literal("REACTION_UPDATE"),
  roomId: z.string().min(1),
  roomType: RoomTypeSchema,
  payload: z.object({
    messageId: z.string().min(1),
    userId: z.string().min(1),
    emoji: z.string().min(1),
    active: z.boolean(),
  }),
});

export const RedisPinUpdateEventSchema = z.object({
  type: z.literal("PIN_UPDATE"),
  roomId: z.string().min(1),
  roomType: RoomTypeSchema,
  payload: z.object({
    messageId: z.string().min(1),
    userId: z.string().min(1),
    pinned: z.boolean(),
  }),
});

// Someone started or stopped typing. Never stored.
export const RedisTypingUpdateEventSchema = z.object({
  type: z.literal("TYPING_UPDATE"),
  roomId: z.string().min(1),
  roomType: RoomTypeSchema,
  payload: z.object({
    userId: z.string().min(1),
    username: z.string(),
    isTyping: z.boolean(),
  }),
});

// Delivered to everyone in the user's servers and to their DM partners.
export const RedisPresenceUpdateEventSchema = z.object({
  type: z.literal("PRESENCE_UPDATE"),
  serverIds: z.array(z.string().min(1)),
  peerIds: z.array(z.string().min(1)),
  payload: z.object({
    userId: z.string().min(1),
    status: PresenceStatusSchema,
    lastSeenAt: z.string().nullable(),
  }),
});

// Membership and channel changes, published by the HTTP API once they are
// committed, so gateways can update their rooms and tell connected clients.
export const RedisMemberAddedEventSchema = z.object({
  type: z.literal("MEMBER_ADDED"),
  serverId: z.string().min(1),
  payload: z.object({ userId: z.string().min(1) }),
});

export const RedisMemberRemovedEventSchema = z.object({
  type: z.literal("MEMBER_REMOVED"),
  serverId: z.string().min(1),
  // `kicked`: someone removed them, rather than them leaving.
  payload: z.object({ userId: z.string().min(1), kicked: z.boolean() }),
});

export const RedisMemberUpdatedEventSchema = z.object({
  type: z.literal("MEMBER_UPDATED"),
  serverId: z.string().min(1),
  payload: z.object({ userId: z.string().min(1), role: ServerRoleSchema }),
});

const RedisChannelSchema = ChannelSchema.extend({
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const RedisChannelCreatedEventSchema = z.object({
  type: z.literal("CHANNEL_CREATED"),
  serverId: z.string().min(1),
  payload: z.object({ channel: RedisChannelSchema }),
});

export const RedisChannelUpdatedEventSchema = z.object({
  type: z.literal("CHANNEL_UPDATED"),
  serverId: z.string().min(1),
  payload: z.object({ channel: RedisChannelSchema }),
});

export const RedisChannelDeletedEventSchema = z.object({
  type: z.literal("CHANNEL_DELETED"),
  serverId: z.string().min(1),
  payload: z.object({ channelId: z.string().min(1) }),
});

export const RedisServerDeletedEventSchema = z.object({
  type: z.literal("SERVER_DELETED"),
  serverId: z.string().min(1),
  payload: z.object({ channelIds: z.array(z.string().min(1)) }),
});

// Someone signed out, or signed out their other devices.
export const RedisSessionsEndedEventSchema = z.object({
  type: z.literal("SESSIONS_ENDED"),
  userId: z.string().min(1),
  payload: z.object({ sessionIds: z.array(z.string().min(1)) }),
});

// An event couldn't be published, so gateways must re-read what they and their
// clients know (see createMissedEventsNotice).
export const RedisEventsMissedEventSchema = z.object({
  type: z.literal("EVENTS_MISSED"),
});

export const RedisRoomEventSchema = z.discriminatedUnion("type", [
  RedisSessionsEndedEventSchema,
  RedisTypingUpdateEventSchema,
  RedisPresenceUpdateEventSchema,
  RedisMemberAddedEventSchema,
  RedisMemberRemovedEventSchema,
  RedisMemberUpdatedEventSchema,
  RedisChannelCreatedEventSchema,
  RedisChannelUpdatedEventSchema,
  RedisChannelDeletedEventSchema,
  RedisServerDeletedEventSchema,
  RedisPinUpdateEventSchema,
  RedisReactionUpdateEventSchema,
  RedisMessageNewEventSchema,
  RedisReadUpdateEventSchema,
  RedisMessageUpdatedEventSchema,
  RedisMessageDeletedEventSchema,
  RedisEventsMissedEventSchema,
]);

export type RedisRoomEvent = z.infer<typeof RedisRoomEventSchema>;
