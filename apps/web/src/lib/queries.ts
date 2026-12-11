import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";

import type { ReplyPreview, ServerRole, ThreadSummary } from "@repo/shared";

import {
  api,
  type Channel,
  type ConversationSummary,
  type HistoryCursor,
  type MessagePage,
  type ServerDetail,
  type ServerMember,
  type ServerSummary,
  type ThreadPage,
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
/** All loaded threads of a room; append a root id for one. */
export const roomThreadsKey = (room: Room) => ["thread", room.type, room.id] as const;
/** The Threads page. */
export const threadsKey = ["threads"] as const;
export const pinsKey = (room: Room) => ["pins", room.type, room.id] as const;

export type MessagesData = InfiniteData<MessagePage, HistoryCursor | undefined>;
export type ThreadData = InfiniteData<ThreadPage, string | undefined>;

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
  forgetRoom(queryClient, { type: "CHANNEL", id: channelId });
}

function forgetRoom(queryClient: QueryClient, room: Room): void {
  queryClient.removeQueries({ queryKey: messagesKey(room) });
  queryClient.removeQueries({ queryKey: roomThreadsKey(room) });
}

/** Drops everything cached about a server you left or that was deleted. */
export function removeServer(queryClient: QueryClient, serverId: string): void {
  const server = queryClient.getQueryData<ServerDetail>(serverKey(serverId));
  for (const channel of server?.channels ?? []) {
    forgetRoom(queryClient, { type: "CHANNEL", id: channel.id });
  }
  queryClient.setQueryData<ServerSummary[]>(serversKey, (servers) => servers?.filter((s) => s.id !== serverId));
  queryClient.removeQueries({ queryKey: serverKey(serverId) });
  queryClient.removeQueries({ queryKey: membersKey(serverId) });
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

/** Live messages that arrive while a room's history is loading, so the loaded page can't miss them. */
const arrivals = new Map<string, WireMessage[]>();

async function fetchHistory(room: Room, cursor: HistoryCursor | undefined): Promise<MessagePage> {
  const key = roomKey(room);
  const arrived: WireMessage[] = [];
  arrivals.set(key, arrived);
  try {
    const page = await api.messages(room.type, room.id, cursor);
    if (page.hasNewer) return page;
    const loaded = new Set(page.messages.map((m) => m.id));
    return { ...page, messages: [...page.messages, ...arrived.filter((m) => !loaded.has(m.id))] };
  } finally {
    if (arrivals.get(key) === arrived) arrivals.delete(key);
  }
}

/**
 * Message history, newest page first. Normally `pages[0]` is the latest page
 * and live messages are appended to it; older pages load via `fetchNextPage`.
 * After jumping to an old message (`loadMessage`) it's a stretch of the past
 * instead: `pages[0].hasNewer` is true, live messages are left out, and newer
 * pages load via `fetchPreviousPage` until it has caught up.
 */
export function useMessages(room: Room) {
  return useInfiniteQuery({
    queryKey: messagesKey(room),
    queryFn: ({ pageParam }) => fetchHistory(room, pageParam),
    initialPageParam: undefined as HistoryCursor | undefined,
    getNextPageParam: (oldest): HistoryCursor | undefined =>
      oldest.hasMore && oldest.nextCursor ? { before: oldest.nextCursor } : undefined,
    getPreviousPageParam: (newest): HistoryCursor | undefined =>
      newest.hasNewer && newest.newerCursor ? { after: newest.newerCursor } : undefined,
    staleTime: Infinity, // kept fresh by the realtime layer
  });
}

/** Whether the loaded history is a stretch of the past rather than the latest messages. */
export function isPastHistory(queryClient: QueryClient, room: Room): boolean {
  return queryClient.getQueryData<MessagesData>(messagesKey(room))?.pages[0]?.hasNewer ?? false;
}

async function replaceHistory(queryClient: QueryClient, room: Room, cursor: HistoryCursor | undefined) {
  await queryClient.cancelQueries({ queryKey: messagesKey(room) });
  const page = await fetchHistory(room, cursor);
  queryClient.setQueryData<MessagesData>(messagesKey(room), { pages: [page], pageParams: [cursor] });
}

/** Makes sure a message is in the room's loaded history. Rejects (404) if it no longer exists. */
export async function loadMessage(queryClient: QueryClient, room: Room, messageId: string): Promise<void> {
  const data = queryClient.getQueryData<MessagesData>(messagesKey(room));
  if (data?.pages.some((page) => page.messages.some((m) => m.id === messageId))) return;
  await replaceHistory(queryClient, room, { around: messageId });
}

/** Goes back from a stretch of the past to the latest messages. */
export function loadLatest(queryClient: QueryClient, room: Room): Promise<void> {
  return replaceHistory(queryClient, room, undefined);
}

/** A thread's replies, newest page first like `useMessages`; its first message is on every page. */
export function useThread(room: Room, rootId: string) {
  return useInfiniteQuery({
    queryKey: [...roomThreadsKey(room), rootId],
    queryFn: ({ pageParam }) => api.thread(room.type, room.id, rootId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined),
    staleTime: Infinity, // kept fresh by the realtime layer
  });
}

/**
 * Applies `update` to every cached copy of the room's messages, in its history
 * and its loaded threads. Return the message itself to leave it unchanged, or
 * null to drop it.
 */
function updateMessages(
  queryClient: QueryClient,
  room: Room,
  update: (message: WireMessage) => WireMessage | null
): void {
  function updatePages<P extends MessagePage, C>(data: InfiniteData<P, C> | undefined) {
    if (!data) return data;
    let changed = false;
    const apply = (message: WireMessage) => {
      const next = update(message);
      if (next !== message) changed = true;
      return next;
    };
    const pages = data.pages.map((page) => ({
      ...page,
      messages: page.messages.flatMap((message) => apply(message) ?? []),
      ...("root" in page && page.root ? { root: apply(page.root as WireMessage) } : {}),
    }));
    return changed ? { ...data, pages } : data;
  }

  queryClient.setQueryData<MessagesData>(messagesKey(room), updatePages);
  queryClient.setQueriesData<ThreadData>({ queryKey: roomThreadsKey(room) }, updatePages);
}

/** Applies `update` to one message wherever it's cached. */
export function patchMessage(
  queryClient: QueryClient,
  room: Room,
  messageId: string,
  update: (message: WireMessage) => WireMessage | null
): void {
  updateMessages(queryClient, room, (message) => (message.id === messageId ? update(message) : message));
}

/** Keeps reply previews that quote `messageId` in step with the original. */
function patchReplies(queryClient: QueryClient, room: Room, messageId: string, patch: Partial<ReplyPreview>): void {
  updateMessages(queryClient, room, (message) =>
    message.replyTo?.id === messageId ? { ...message, replyTo: { ...message.replyTo, ...patch } } : message
  );
}

/**
 * Stores the server's latest summary on a thread's first message. Summaries
 * sent with new replies may arrive out of order, so an older one is ignored;
 * after a delete (`force`) going back is expected.
 */
export function setThreadSummary(
  queryClient: QueryClient,
  room: Room,
  rootId: string,
  thread: ThreadSummary | null,
  force = false
): void {
  patchMessage(queryClient, room, rootId, (root) => {
    const current = root.thread;
    const outdated =
      current &&
      thread &&
      (thread.lastAt < current.lastAt || (thread.lastAt === current.lastAt && thread.count < current.count));
    return outdated && !force ? root : { ...root, thread };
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

  function append<P extends MessagePage, C>(data: InfiniteData<P, C> | undefined) {
    if (!data || data.pages.length === 0 || data.pages[0]!.hasNewer) return data;
    const exists = data.pages.some((page) => page.messages.some((m) => m.id === message.id));
    if (exists) return data;

    const [latest, ...older] = data.pages;
    return { ...data, pages: [{ ...latest!, messages: [...latest!.messages, message] }, ...older] };
  }

  arrivals.get(roomKey(room))?.push(message);
  queryClient.setQueryData<MessagesData>(messagesKey(room), append);
  if (message.threadRootId) {
    queryClient.setQueryData<ThreadData>([...roomThreadsKey(room), message.threadRootId], append);
  }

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
