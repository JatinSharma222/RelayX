import { z } from 'zod';

import { type UserId, type PublicUser } from './user';
import { type Channel } from './channel';
import { type Message, ReactionEmojiSchema, type ThreadSummary } from './message';
import { type UserPresence } from './presence';
import { type ServerRole } from './server';

// ==========================================
// Shared WebSocket Types
// ==========================================

export const RoomTypeSchema = z.enum([
  'CHANNEL',
  'CONVERSATION',
]);

export type RoomType = z.infer<typeof RoomTypeSchema>;

// ==========================================
// Client -> Server Event Schemas
// ==========================================

export const RoomJoinEventSchema = z.object({
  type: z.literal('ROOM_JOIN'),
  payload: z.object({
    roomId: z.string().min(1),
    roomType: RoomTypeSchema,
  }),
});

export const RoomLeaveEventSchema = z.object({
  type: z.literal('ROOM_LEAVE'),
  payload: z.object({
    roomId: z.string().min(1),
    roomType: RoomTypeSchema,
  }),
});

export const MessageSendEventSchema = z.object({
  type: z.literal('MESSAGE_SEND'),
  payload: z.object({
    clientTempId: z.string().min(1),
    roomId: z.string().min(1),
    roomType: RoomTypeSchema,
    content: z.string().min(1).max(4000),
    // A message in the same room this one replies to.
    replyToId: z.string().min(1).optional(),
  }),
});

export const TypingUpdateEventSchema = z.object({
  type: z.literal('TYPING_UPDATE'),
  payload: z.object({
    roomId: z.string().min(1),
    roomType: RoomTypeSchema,
    isTyping: z.boolean(),
  }),
});

export const PresenceSetEventSchema = z.object({
  type: z.literal('PRESENCE_SET'),
  payload: z.object({
    status: z.enum(['ONLINE', 'IDLE', 'DND']),
  }),
});

export const HistoryRequestEventSchema = z.object({
  type: z.literal('HISTORY_REQUEST'),
  payload: z.object({
    roomId: z.string().min(1),
    roomType: RoomTypeSchema,
    limit: z.number().int().min(1).max(100),
    before: z.string().min(1).optional(),
  }),
});

export const RoomReadEventSchema = z.object({
  type: z.literal('ROOM_READ'),
  payload: z.object({
    roomId: z.string().min(1),
    roomType: RoomTypeSchema,
    // The newest message the user has seen in the room.
    messageId: z.string().min(1),
  }),
});

export const RoomUnreadEventSchema = z.object({
  type: z.literal('ROOM_UNREAD'),
  payload: z.object({
    roomId: z.string().min(1),
    roomType: RoomTypeSchema,
    // Unread from this message on; defaults to the newest message from someone else.
    messageId: z.string().min(1).optional(),
  }),
});

export const MessageEditEventSchema = z.object({
  type: z.literal('MESSAGE_EDIT'),
  payload: z.object({
    messageId: z.string().min(1),
    content: z.string().trim().min(1).max(4000),
  }),
});

export const MessageDeleteEventSchema = z.object({
  type: z.literal('MESSAGE_DELETE'),
  payload: z.object({
    messageId: z.string().min(1),
  }),
});

export const ReactionSetEventSchema = z.object({
  type: z.literal('REACTION_SET'),
  payload: z.object({
    messageId: z.string().min(1),
    emoji: ReactionEmojiSchema,
    // true adds your reaction, false removes it.
    active: z.boolean(),
  }),
});

export const PinSetEventSchema = z.object({
  type: z.literal('PIN_SET'),
  payload: z.object({
    messageId: z.string().min(1),
    pinned: z.boolean(),
  }),
});

// ==========================================
// Client -> Server Event Union
// ==========================================

export const ClientWsEventSchema = z.discriminatedUnion('type', [
  RoomJoinEventSchema,
  RoomLeaveEventSchema,
  MessageSendEventSchema,
  TypingUpdateEventSchema,
  PresenceSetEventSchema,
  HistoryRequestEventSchema,
  RoomReadEventSchema,
  RoomUnreadEventSchema,
  MessageEditEventSchema,
  MessageDeleteEventSchema,
  ReactionSetEventSchema,
  PinSetEventSchema,
]);

export type ClientWsEvent = z.infer<typeof ClientWsEventSchema>;

// ==========================================
// Server -> Client Events
// ==========================================

export type ServerWsEvent =
  | {
    // Sent first on every connection: the gateway only accepts signed-in users.
    type: 'AUTH_SUCCESS';
    payload: {
      user: PublicUser;
    };
  }
  | {
    type: 'MESSAGE_NEW';
    payload: {
      message: Message;
      roomId: string;
      roomType: RoomType;
      clientTempId?: string;
      // Replies only: their thread, including this reply.
      thread?: ThreadSummary;
    };
  }
  | {
    type: 'MESSAGE_ACK';
    payload: {
      clientTempId: string;
      message: Message;
      isDuplicate: boolean;
    };
  }
  | {
    type: 'TYPING_UPDATE';
    payload: {
      roomId: string;
      roomType: RoomType;
      userId: UserId;
      username: string;
      isTyping: boolean;
    };
  }
  | {
    type: 'PRESENCE_UPDATE';
    payload: UserPresence;
  }
  | {
    // Sent once after authentication: presence of everyone the user has a DM with
    type: 'PRESENCE_SNAPSHOT';
    payload: {
      presences: UserPresence[];
    };
  }
  | {
    type: 'MESSAGE_UPDATED';
    payload: {
      message: Message;
      roomId: string;
      roomType: RoomType;
    };
  }
  | {
    type: 'MESSAGE_DELETED';
    payload: {
      messageId: string;
      roomId: string;
      roomType: RoomType;
      // Replies only: their thread and what's left of it (null: no replies).
      threadRootId?: string;
      thread?: ThreadSummary | null;
    };
  }
  | {
    type: 'PIN_UPDATE';
    payload: {
      messageId: string;
      roomId: string;
      roomType: RoomType;
      userId: UserId;
      pinned: boolean;
    };
  }
  | {
    type: 'REACTION_UPDATE';
    payload: {
      messageId: string;
      roomId: string;
      roomType: RoomType;
      userId: UserId;
      emoji: string;
      active: boolean;
    };
  }
  | {
    // Someone (you, on any device, or a DM partner) read up to a message.
    type: 'READ_UPDATE';
    payload: {
      roomId: string;
      roomType: RoomType;
      userId: UserId;
      lastReadMessageId: string;
      lastReadAt: string;
      // The marker moved back (you marked the room unread).
      markedUnread?: boolean;
    };
  }
  | {
    // Someone joined a server you're in, or you did (on any device).
    type: 'MEMBER_ADDED';
    payload: {
      serverId: string;
      userId: UserId;
    };
  }
  | {
    // Someone left a server you're in, or you did (on any device).
    type: 'MEMBER_REMOVED';
    payload: {
      serverId: string;
      userId: UserId;
      // Removed by an owner or admin, rather than leaving.
      kicked: boolean;
    };
  }
  | {
    type: 'MEMBER_UPDATED';
    payload: {
      serverId: string;
      userId: UserId;
      role: ServerRole;
    };
  }
  | {
    type: 'CHANNEL_CREATED';
    payload: {
      serverId: string;
      channel: Channel;
    };
  }
  | {
    // Renamed, or its topic changed.
    type: 'CHANNEL_UPDATED';
    payload: {
      serverId: string;
      channel: Channel;
    };
  }
  | {
    type: 'CHANNEL_DELETED';
    payload: {
      serverId: string;
      channelId: string;
    };
  }
  | {
    type: 'SERVER_DELETED';
    payload: {
      serverId: string;
    };
  }
  | {
    // The gateway may have missed events, so reload anything they keep up to date.
    type: 'RESYNC';
    payload: Record<string, never>;
  }
  | {
    type: 'ERROR';
    payload: {
      code: string;
      message: string;
    };
  }
  | {
    type: 'HISTORY_RESPONSE';
    payload: {
      roomId: string;
      roomType: RoomType;
      messages: Message[];
      hasMore: boolean;
      nextCursor: string | null;
    };
  };
