import { pgTable, text, timestamp, boolean, integer, uniqueIndex, index, check, primaryKey, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// --------------------------------------------------------------------------
// 1. Users Table
// --------------------------------------------------------------------------
export const users = pgTable('users', {
  id: text('id').primaryKey(), // cuid2
  username: text('username').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  bio: text('bio'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// --------------------------------------------------------------------------
// 2. Servers Table (Discord Guilds / Workspaces)
// --------------------------------------------------------------------------
export const servers = pgTable('servers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  iconUrl: text('icon_url'),
  ownerId: text('owner_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  inviteCode: text('invite_code').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// --------------------------------------------------------------------------
// 3. Server Members Table
// --------------------------------------------------------------------------
export const serverMembers = pgTable('server_members', {
  id: text('id').primaryKey(),
  serverId: text('server_id').notNull().references(() => servers.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: text('role', { enum: ['OWNER', 'ADMIN', 'MEMBER'] }).notNull().default('MEMBER'),
  nickname: text('nickname'),
  joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex('server_members_server_user_idx').on(table.serverId, table.userId),
]);

// --------------------------------------------------------------------------
// 4. Channels Table (Channels inside a server)
// --------------------------------------------------------------------------
export const channels = pgTable('channels', {
  id: text('id').primaryKey(),
  serverId: text('server_id').notNull().references(() => servers.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  topic: text('topic'),
  type: text('type', { enum: ['TEXT', 'VOICE'] }).notNull().default('TEXT'),
  position: integer('position').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('channels_server_position_idx').on(table.serverId, table.position),
]);

// --------------------------------------------------------------------------
// 5. Conversations Table (1:1 Direct Messages)
// --------------------------------------------------------------------------
export const conversations = pgTable('conversations', {
  id: text('id').primaryKey(),
  userOneId: text('user_one_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  userTwoId: text('user_two_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
}, (table) => [
  uniqueIndex('conversations_user_pair_idx')
    .on(table.userOneId, table.userTwoId),

  check(
    'conversation_different_users_check',
    sql`${table.userOneId} <> ${table.userTwoId}`
  ),
]);

// --------------------------------------------------------------------------
// 6. Messages Table (Lean, high performance)
// --------------------------------------------------------------------------
export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  senderId: text('sender_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  channelId: text('channel_id').references(() => channels.id, { onDelete: 'cascade' }),
  conversationId: text('conversation_id').references(() => conversations.id, { onDelete: 'cascade' }),
  content: text('content').notNull(),
  clientTempId: text('client_temp_id').notNull(),
  replyToId: text('reply_to_id').references((): AnyPgColumn => messages.id, { onDelete: 'set null' }),
  // The thread's first message, set on every reply (a reply to a reply joins the same thread).
  threadRootId: text('thread_root_id').references((): AnyPgColumn => messages.id, { onDelete: 'set null' }),
  isEdited: boolean('is_edited').notNull().default(false),
  // Soft delete keeps the row so pagination cursors stay valid; content is wiped.
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index('messages_channel_created_idx').on(table.channelId, table.createdAt),
  index('messages_conversation_created_idx').on(table.conversationId, table.createdAt),
  index('messages_thread_created_idx')
    .on(table.threadRootId, table.createdAt)
    .where(sql`${table.threadRootId} IS NOT NULL`),
  // Message search. Queries must use this exact expression to hit the index.
  index('messages_search_idx').using('gin', sql`to_tsvector('simple', ${table.content})`),
  check(
    'message_target_check',
    sql`(${table.channelId} IS NOT NULL AND ${table.conversationId} IS NULL) OR (${table.channelId} IS NULL AND ${table.conversationId} IS NOT NULL)`
  ),
  uniqueIndex('messages_sender_client_temp_idx')
    .on(table.senderId, table.clientTempId),
]);

// --------------------------------------------------------------------------
// 7. Read States (how far each user has read in each room)
// --------------------------------------------------------------------------
export const readStates = pgTable('read_states', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  channelId: text('channel_id').references(() => channels.id, { onDelete: 'cascade' }),
  conversationId: text('conversation_id').references(() => conversations.id, { onDelete: 'cascade' }),
  lastReadMessageId: text('last_read_message_id').notNull(),
  lastReadAt: timestamp('last_read_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex('read_states_user_channel_idx').on(table.userId, table.channelId),
  uniqueIndex('read_states_user_conversation_idx').on(table.userId, table.conversationId),
  check(
    'read_state_target_check',
    sql`(${table.channelId} IS NOT NULL AND ${table.conversationId} IS NULL) OR (${table.channelId} IS NULL AND ${table.conversationId} IS NOT NULL)`
  ),
]);

// --------------------------------------------------------------------------
// 8. Message Reactions
// --------------------------------------------------------------------------
export const messageReactions = pgTable('message_reactions', {
  messageId: text('message_id').notNull().references(() => messages.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  emoji: text('emoji').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.messageId, table.userId, table.emoji] }),
]);

// --------------------------------------------------------------------------
// 9. Room Preferences (per-user pin / mute of a channel or conversation)
// --------------------------------------------------------------------------
export const roomPrefs = pgTable('room_prefs', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  channelId: text('channel_id').references(() => channels.id, { onDelete: 'cascade' }),
  conversationId: text('conversation_id').references(() => conversations.id, { onDelete: 'cascade' }),
  pinnedAt: timestamp('pinned_at', { withTimezone: true }),
  muted: boolean('muted').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex('room_prefs_user_channel_idx').on(table.userId, table.channelId),
  uniqueIndex('room_prefs_user_conversation_idx').on(table.userId, table.conversationId),
  check(
    'room_prefs_target_check',
    sql`(${table.channelId} IS NOT NULL AND ${table.conversationId} IS NULL) OR (${table.channelId} IS NULL AND ${table.conversationId} IS NOT NULL)`
  ),
]);

// --------------------------------------------------------------------------
// 10. Pinned Messages (shared by everyone in the room)
// --------------------------------------------------------------------------
export const messagePins = pgTable('message_pins', {
  messageId: text('message_id').primaryKey().references(() => messages.id, { onDelete: 'cascade' }),
  pinnedBy: text('pinned_by').references(() => users.id, { onDelete: 'set null' }),
  pinnedAt: timestamp('pinned_at', { withTimezone: true }).defaultNow().notNull(),
});

// --------------------------------------------------------------------------
// 11. Sessions (one per sign-in; the auth token is only valid while its row exists)
// --------------------------------------------------------------------------
export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (table) => [
  index('sessions_user_idx').on(table.userId),
]);
