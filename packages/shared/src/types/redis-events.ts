import { z } from "zod";
import { MessageSchema } from "./message.ts";

const RedisMessageSchema = MessageSchema.extend({
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  deletedAt: z.coerce.date().nullable().optional(),
});

const RoomTypeSchema = z.enum(["CHANNEL", "CONVERSATION"]);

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
  payload: z.object({ messageId: z.string().min(1) }),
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

export const RedisRoomEventSchema = z.discriminatedUnion("type", [
  RedisPinUpdateEventSchema,
  RedisReactionUpdateEventSchema,
  RedisMessageNewEventSchema,
  RedisReadUpdateEventSchema,
  RedisMessageUpdatedEventSchema,
  RedisMessageDeletedEventSchema,
]);

export type RedisRoomEvent = z.infer<typeof RedisRoomEventSchema>;
