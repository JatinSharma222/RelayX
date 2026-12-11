import { z } from 'zod';
import { UserIdSchema, PublicUserSchema } from './user';
import { ChannelIdSchema } from './channel';
import { ConversationIdSchema } from './conversation';

export const MessageIdSchema = z.string().min(1);
export type MessageId = z.infer<typeof MessageIdSchema>;

// One emoji (sequence) — a short string that contains a pictograph.
export const ReactionEmojiSchema = z
  .string()
  .min(1)
  .max(16)
  .regex(/^[^\s]*\p{Extended_Pictographic}[^\s]*$/u, 'Must be an emoji');

export const MessageReactionSchema = z.object({
  emoji: ReactionEmojiSchema,
  userIds: z.array(UserIdSchema),
});
export type MessageReaction = z.infer<typeof MessageReactionSchema>;

// A short copy of the message being replied to, embedded in the reply.
export const ReplyPreviewSchema = z.object({
  id: MessageIdSchema,
  senderId: UserIdSchema,
  content: z.string(),
  deleted: z.boolean(),
});
export type ReplyPreview = z.infer<typeof ReplyPreviewSchema>;

/** A thread's replies at a glance, carried by its first message. */
export const ThreadSummarySchema = z.object({
  count: z.number().int().positive(),
  lastAt: z.string().min(1),
  // The first few people to reply, in order.
  senderIds: z.array(UserIdSchema),
});
export type ThreadSummary = z.infer<typeof ThreadSummarySchema>;

export const MessageSchema = z.object({
  id: MessageIdSchema,
  senderId: UserIdSchema,
  sender: PublicUserSchema.optional(),
  // Scoped to either a Channel or a DM Conversation:
  channelId: ChannelIdSchema.nullable().optional(),
  conversationId: ConversationIdSchema.nullable().optional(),
  content: z.string().min(1).max(4000), // Discord character limit standard
  isEdited: z.boolean().default(false),
  deletedAt: z.date().nullable().optional(),
  reactions: z.array(MessageReactionSchema).optional(),
  replyToId: MessageIdSchema.nullable().optional(),
  replyTo: ReplyPreviewSchema.nullable().optional(),
  // Replies: the first message of their thread. First messages: the thread's replies, if any.
  threadRootId: MessageIdSchema.nullable().optional(),
  thread: ThreadSummarySchema.nullable().optional(),
  pinned: z.boolean().optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type Message = z.infer<typeof MessageSchema>;

// Cursor-based pagination query
export const GetMessagesQuerySchema = z.object({
  channelId: ChannelIdSchema.optional(),
  conversationId: ConversationIdSchema.optional(),
  limit: z.coerce.number().min(1).max(100).default(50),
  before: MessageIdSchema.optional(), // Fetch older messages before this ID
});
export type GetMessagesQuery = z.infer<typeof GetMessagesQuerySchema>;
