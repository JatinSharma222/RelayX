import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";

import type { ReplyPreview, ServerRole } from "@repo/shared";

import {
  api,
  type Channel,
  type ConversationSummary,
  type MessagePage,
  type ServerDetail,
  type ServerMember,
  type ServerSummary,
  type WireMessage,
} from "./api";

// ---------------------------------------------------------------------------
// Rooms: a DM conversation or a server channel
// ---------------------------------------------------------------------------

export type RoomType = "CONVERSATION" | "CHANNEL";
export type Room = { type: RoomType; id: string };

/** Stable string key for a room (ids are only unique per type). */
export function roomKey(room: Room): string {
  return `${room.type}:${room.id}`;
}

export function roomOfMessage(message: WireMessage): Room | null {
  if (message.conversationId) return { type: "CONVERSATION", id: message.conversationId };
  if (message.channelId) return { type: "CHANNEL", id: message.channelId };
  return null;
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

export const conversationsKey = ["conversations"] as const;
export const serversKey = ["servers"] as const;
export const serverKey = (serverId: string) => ["server", serverId] as const;
export const membersKey = (serverId: string) => ["members", serverId] as const;
export const messagesKey = (room: Room) => ["messages", room.type, room.id] as const;
export const pinsKey = (room: Room) => ["pins", room.type, room.id] as const;

export type MessagesData = InfiniteData<MessagePage, string | undefined>;

// ---------------------------------------------------------------------------
// Conversations (DMs)
// ---------------------------------------------------------------------------

/** Most recent activity first (the server doesn't bump updatedAt on new messages). */
function byRecentActivity(a: ConversationSummary, b: ConversationSummary): number {
  const at = a.lastMessage?.createdAt ?? a.createdAt;
  const bt = b.lastMessage?.createdAt ?? b.createdAt;
  return new Date(bt).getTime() - new Date(at).getTime();
}

export function useConversations() {
  return useQuery({
    queryKey: conversationsKey,
    queryFn: api.conversations,
    select: (conversations) => [...conversations].sort(byRecentActivity),
  });
}

export function useConversation(conversationId: string | undefined) {
  const query = useConversations();
  return {
    ...query,
    conversation: conversationId ? query.data?.find((c) => c.id === conversationId) : undefined,
  };
}

// ---------------------------------------------------------------------------
// Servers & channels
// ---------------------------------------------------------------------------

export function useServers() {
  return useQuery({ queryKey: serversKey, queryFn: api.servers });
}

export function useServer(serverId: string | undefined) {
  return useQuery({
    queryKey: serverKey(serverId ?? ""),
    queryFn: () => api.server(serverId!),
    enabled: Boolean(serverId),
  });
}

export function useMembers(serverId: string | undefined) {
  return useQuery({
    queryKey: membersKey(serverId ?? ""),
    queryFn: () => api.members(serverId!),
    enabled: Boolean(serverId),
    staleTime: 60_000,
  });
}

/** Adds a new channel to its server's cached list (no-op if it's already there). */
export function insertChannel(queryClient: QueryClient, serverId: string, channel: Channel): void {
  queryClient.setQueryData<ServerDetail>(serverKey(serverId), (server) =>
    !server || server.channels.some((c) => c.id === channel.id)
      ? server
      : { ...server, channels: [...server.channels, channel] }
  );
}

/** Applies a channel's new name or topic. */
export function replaceChannel(queryClient: QueryClient, serverId: string, channel: Channel): void {
  queryClient.setQueryData<ServerDetail>(serverKey(serverId), (server) =>
    server ? { ...server, channels: server.channels.map((c) => (c.id === channel.id ? channel : c)) } : server
  );
}

export function setMemberRole(queryClient: QueryClient, serverId: string, userId: string, role: ServerRole): void {
  queryClient.setQueryData<ServerMember[]>(membersKey(serverId), (members) =>
    members?.map((member) => (member.id === userId ? { ...member, role } : member))
  );
}

/** Drops a deleted channel and its cached history. */
export function removeChannel(queryClient: QueryClient, serverId: string, channelId: string): void {
  queryClient.setQueryData<ServerDetail>(serverKey(serverId), (server) =>
    server ? { ...server, channels: server.channels.filter((c) => c.id !== channelId) } : server
  );
  queryClient.removeQueries({ queryKey: messagesKey({ type: "CHANNEL", id: channelId }) });
}

/** Drops everything cached about a server you left or that was deleted. */
export function removeServer(queryClient: QueryClient, serverId: string): void {
  const server = queryClient.getQueryData<ServerDetail>(serverKey(serverId));
  for (const channel of server?.channels ?? []) {
    queryClient.removeQueries({ queryKey: messagesKey({ type: "CHANNEL", id: channel.id }) });
  }
  queryClient.setQueryData<ServerSummary[]>(serversKey, (servers) => servers?.filter((s) => s.id !== serverId));
  queryClient.removeQueries({ queryKey: serverKey(serverId) });
  queryClient.removeQueries({ queryKey: membersKey(serverId) });
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

/**
 * Message history, newest page first. `pages[0]` is the latest page and new
 * live messages are appended to it; older pages load via `fetchNextPage`.
 */
export function useMessages(room: Room) {
  return useInfiniteQuery({
    queryKey: messagesKey(room),
    queryFn: ({ pageParam }) =>
      room.type === "CONVERSATION"
        ? api.messages(room.id, pageParam)
        : api.channelMessages(room.id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined),
    staleTime: Infinity, // kept fresh by the realtime layer
  });
}

/** Applies `update` to one message in a room's cached history. */
export function patchMessage(
  queryClient: QueryClient,
  room: Room,
  messageId: string,
  update: (message: WireMessage) => WireMessage | null
): void {
  queryClient.setQueryData<MessagesData>(messagesKey(room), (data) => {
    if (!data) return data;
    let changed = false;
    const pages = data.pages.map((page) => {
      if (!page.messages.some((m) => m.id === messageId)) return page;
      changed = true;
      return {
        ...page,
        messages: page.messages.flatMap((m) => {
          if (m.id !== messageId) return [m];
          const next = update(m);
          return next ? [next] : [];
        }),
      };
    });
    return changed ? { ...data, pages } : data;
  });
}

/** Keeps reply previews that quote `messageId` in step with the original. */
function patchReplies(queryClient: QueryClient, room: Room, messageId: string, patch: Partial<ReplyPreview>): void {
  queryClient.setQueryData<MessagesData>(messagesKey(room), (data) => {
    if (!data) return data;
    let changed = false;
    const pages = data.pages.map((page) => ({
      ...page,
      messages: page.messages.map((m) => {
        if (m.replyTo?.id !== messageId) return m;
        changed = true;
        return { ...m, replyTo: { ...m.replyTo, ...patch } };
      }),
    }));
    return changed ? { ...data, pages } : data;
  });
}

export function usePins(room: Room) {
  return useQuery({ queryKey: pinsKey(room), queryFn: () => api.pins(room.type, room.id), staleTime: 30_000 });
}

/** Flags a cached message as pinned or not, and refreshes the room's pin list. */
export function applyPin(queryClient: QueryClient, room: Room, messageId: string, pinned: boolean): void {
  patchMessage(queryClient, room, messageId, (message) => ({ ...message, pinned }));
  void queryClient.invalidateQueries({ queryKey: pinsKey(room) });
}

/** Adds or removes one user's reaction in the cache (idempotent). */
export function applyReaction(
  queryClient: QueryClient,
  room: Room,
  messageId: string,
  userId: string,
  emoji: string,
  active: boolean
): void {
  patchMessage(queryClient, room, messageId, (message) => {
    const reactions = (message.reactions ?? []).map((r) => ({ ...r, userIds: [...r.userIds] }));
    const existing = reactions.find((r) => r.emoji === emoji);
    const has = existing?.userIds.includes(userId) ?? false;
    if (active === has) return message;

    if (active) {
      if (existing) existing.userIds.push(userId);
      else reactions.push({ emoji, userIds: [userId] });
    } else if (existing) {
      existing.userIds = existing.userIds.filter((id) => id !== userId);
    }

    return { ...message, reactions: reactions.filter((r) => r.userIds.length > 0) };
  });
}

/** Replaces an edited message and refreshes the DM preview if it was the latest. */
export function replaceMessage(queryClient: QueryClient, message: WireMessage): void {
  const room = roomOfMessage(message);
  if (!room) return;
  patchMessage(queryClient, room, message.id, (current) => ({ ...current, ...message }));
  patchReplies(queryClient, room, message.id, { content: message.content });

  if (room.type !== "CONVERSATION") return;
  queryClient.setQueryData<ConversationSummary[]>(conversationsKey, (list) =>
    list?.map((c) =>
      c.id === room.id && c.lastMessage?.createdAt === message.createdAt && c.lastMessage.senderId === message.senderId
        ? { ...c, lastMessage: { ...c.lastMessage, content: message.content } }
        : c
    )
  );
}

/** Drops a deleted message; the DM preview is refetched if it may have changed. */
export function removeMessage(queryClient: QueryClient, room: Room, messageId: string): void {
  let removed: WireMessage | undefined;
  patchMessage(queryClient, room, messageId, (message) => {
    removed = message;
    return null;
  });
  patchReplies(queryClient, room, messageId, { content: "", deleted: true });

  if (room.type !== "CONVERSATION") return;
  const conversation = queryClient
    .getQueryData<ConversationSummary[]>(conversationsKey)
    ?.find((c) => c.id === room.id);
  if (!removed || !conversation?.lastMessage || conversation.lastMessage.createdAt === removed.createdAt) {
    void queryClient.invalidateQueries({ queryKey: conversationsKey });
  }
}

/** Adds a live message to its room's cache (and the DM list preview). */
export function insertMessage(queryClient: QueryClient, message: WireMessage): void {
  const room = roomOfMessage(message);
  if (!room) return;

  queryClient.setQueryData<MessagesData>(messagesKey(room), (data) => {
    if (!data || data.pages.length === 0) return data;
    const exists = data.pages.some((page) => page.messages.some((m) => m.id === message.id));
    if (exists) return data;

    const [latest, ...older] = data.pages;
    return {
      ...data,
      pages: [{ ...latest!, messages: [...latest!.messages, message] }, ...older],
    };
  });

  if (room.type !== "CONVERSATION") return;

  const conversations = queryClient.getQueryData<ConversationSummary[]>(conversationsKey);

  if (!conversations?.some((c) => c.id === room.id)) {
    // A conversation we don't know about yet (someone just messaged us).
    void queryClient.invalidateQueries({ queryKey: conversationsKey });
    return;
  }

  queryClient.setQueryData<ConversationSummary[]>(conversationsKey, (list) =>
    list?.map((c) => {
      if (c.id !== room.id) return c;
      const current = c.lastMessage?.createdAt;
      if (current && new Date(current) > new Date(message.createdAt)) return c;
      return {
        ...c,
        lastMessage: {
          content: message.content,
          senderId: message.senderId,
          createdAt: message.createdAt,
        },
      };
    })
  );
}
