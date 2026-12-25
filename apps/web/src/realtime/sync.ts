import type { QueryClient } from "@tanstack/react-query";

import type { ReplyPreview } from "@repo/shared";

import { api, type Channel, type ConversationSummary, type ServerDetail, type ServerSummary, type WireMessage } from "@/lib/api";
import {
  applyPin,
  applyReaction,
  conversationsKey,
  insertChannel,
  insertMessage,
  membersKey,
  patchMessage,
  removeChannel,
  removeMessage,
  removeServer,
  replaceChannel,
  replaceMessage,
  roomKey,
  roomOfMessage,
  serverKey,
  serversKey,
  setMemberRole,
  setThreadSummary,
  threadsKey,
  type Room,
} from "@/lib/queries";
import { loadSession, saveSession } from "@/lib/local-session";
import { mentions } from "@/lib/mentions";
import { plainText } from "@/lib/rich-text";
import { focusUntil, useFocusStore } from "@/state/focus";
import { useIslandStore } from "@/state/island";
import {
  useOutboxStore,
  usePresenceStore,
  useTypingStore,
  type OutboxItem,
  type SelfStatus,
} from "@/state/live";

import { notify } from "./notifications";
import { relay } from "./relay-client";

const ACK_TIMEOUT_MS = 8_000;
const TYPING_REFRESH_MS = 3_000;
/** A gateway asks all its clients to catch up at once; spread their requests over this long. */
const RESYNC_SPREAD_MS = 2_000;

const ackTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearAckTimer(clientTempId: string) {
  const timer = ackTimers.get(clientTempId);
  if (timer) clearTimeout(timer);
  ackTimers.delete(clientTempId);
}

/** Puts an outbox item on the wire and arms its ACK timeout. */
function transmit(item: OutboxItem): void {
  const outbox = useOutboxStore.getState();

  const sent = relay.send({
    type: "MESSAGE_SEND",
    payload: {
      clientTempId: item.clientTempId,
      roomId: item.room.id,
      roomType: item.room.type,
      content: item.content,
      ...(item.replyTo ? { replyToId: item.replyTo.id } : {}),
    },
  });

  if (!sent) {
    outbox.setStatus(item.clientTempId, "queued");
    return;
  }

  outbox.setStatus(item.clientTempId, "sending");
  clearAckTimer(item.clientTempId);
  ackTimers.set(
    item.clientTempId,
    setTimeout(() => {
      ackTimers.delete(item.clientTempId);
      useOutboxStore.getState().setStatus(item.clientTempId, "failed");
    }, ACK_TIMEOUT_MS)
  );
}

// ---------------------------------------------------------------------------
// Actions used by the UI
// ---------------------------------------------------------------------------

export function sendMessage(room: Room, senderId: string, content: string, replyTo?: ReplyPreview): string {
  const item: OutboxItem = {
    clientTempId: crypto.randomUUID(),
    room,
    senderId,
    content,
    createdAt: new Date().toISOString(),
    replyTo: replyTo ?? null,
    status: "queued",
  };

  useOutboxStore.getState().put(item);
  stopTyping(room);
  transmit(item);
  return item.clientTempId;
}

/** Re-sends with the same clientTempId — the server deduplicates. */
export function retryMessage(clientTempId: string): void {
  const item = useOutboxStore.getState().items[clientTempId];
  if (item) transmit(item);
}

export function retryAllFailed(): void {
  for (const item of Object.values(useOutboxStore.getState().items)) {
    if (item.status === "failed") transmit(item);
  }
}

export function discardMessage(clientTempId: string): void {
  clearAckTimer(clientTempId);
  useOutboxStore.getState().remove(clientTempId);
}

let typingRoom: Room | null = null;
let lastTypingSentAt = 0;

/** Call on every keystroke; throttled to one event per few seconds. */
export function notifyTyping(room: Room): void {
  const now = Date.now();
  const same = typingRoom && roomKey(typingRoom) === roomKey(room);
  if (same && now - lastTypingSentAt < TYPING_REFRESH_MS) return;

  if (typingRoom && !same) stopTyping(typingRoom);

  const sent = relay.send({
    type: "TYPING_UPDATE",
    payload: { roomId: room.id, roomType: room.type, isTyping: true },
  });

  if (sent) {
    typingRoom = room;
    lastTypingSentAt = now;
  }
}

export function stopTyping(room: Room): void {
  if (!typingRoom || roomKey(typingRoom) !== roomKey(room)) return;
  typingRoom = null;
  lastTypingSentAt = 0;
  relay.send({
    type: "TYPING_UPDATE",
    payload: { roomId: room.id, roomType: room.type, isTyping: false },
  });
}

export function setSelfStatus(status: SelfStatus): void {
  // Choosing another status by hand ends focus (and shows what you missed).
  if (status !== "DND") useFocusStore.getState().finish(true);
  usePresenceStore.getState().setSelf(status);
  relay.send({ type: "PRESENCE_SET", payload: { status } });
}

/** Do Not Disturb until a time; your current status comes back afterwards. */
export function startFocus(preset: Parameters<typeof focusUntil>[0]): void {
  const previous = usePresenceStore.getState().self;
  useFocusStore.getState().begin(focusUntil(preset), previous === "DND" ? "ONLINE" : previous);
  setSelfStatus("DND");
}

export function endFocus(): void {
  const session = useFocusStore.getState().finish(true);
  if (session && usePresenceStore.getState().self === "DND") setSelfStatus(session.previous);
}

function checkFocusExpiry(): void {
  const session = useFocusStore.getState().session;
  if (session && new Date(session.until).getTime() <= Date.now()) endFocus();
}

let queryClientRef: QueryClient | null = null;

/** Edits one of your messages (shown immediately; the server confirms to everyone). */
export function editMessage(room: Room, messageId: string, content: string): void {
  if (queryClientRef) {
    patchMessage(queryClientRef, room, messageId, (m) => ({ ...m, content, isEdited: true }));
  }
  relay.send({ type: "MESSAGE_EDIT", payload: { messageId, content } });
}

export function deleteMessage(room: Room, messageId: string): void {
  if (queryClientRef) removeMessage(queryClientRef, room, messageId);
  relay.send({ type: "MESSAGE_DELETE", payload: { messageId } });
}

// ---------------------------------------------------------------------------
// Undo (shown in the Island)
// ---------------------------------------------------------------------------

const UNDO_MS = 5_000;
const undoActions = new Map<string, () => void>();
const pendingDeleteTimers = new Map<string, { timer: ReturnType<typeof setTimeout>; commit: () => void }>();
/** clientTempId → server message id, filled in on ACK (so a send can be undone after it lands). */
const ackedIds = new Map<string, string>();
/** Sends you undid before their ACK arrived: delete them as soon as it does. */
const unsendOnAck = new Map<string, Room>();

function offerUndo(kind: "deleted" | "sent", label: string, action: () => void): void {
  const token = crypto.randomUUID();
  undoActions.set(token, action);
  setTimeout(() => undoActions.delete(token), UNDO_MS + 1_000);
  useIslandStore.getState().showUndo({ kind, label, token });
}

/** Runs the undo the Island is offering. */
export function runUndo(token: string): void {
  const action = undoActions.get(token);
  undoActions.delete(token);
  useIslandStore.getState().clearUndo(token);
  action?.();
}

/**
 * Hides your message at once but only deletes it after a few seconds, so the
 * Island can offer Undo.
 */
export function deleteMessageWithUndo(room: Room, messageId: string): void {
  const island = useIslandStore.getState();
  island.hideMessage(messageId, true);

  const commit = () => {
    pendingDeleteTimers.delete(messageId);
    useIslandStore.getState().hideMessage(messageId, false);
    deleteMessage(room, messageId);
  };
  pendingDeleteTimers.set(messageId, { timer: setTimeout(commit, UNDO_MS), commit });

  offerUndo("deleted", "Message deleted", () => {
    const pending = pendingDeleteTimers.get(messageId);
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingDeleteTimers.delete(messageId);
    useIslandStore.getState().hideMessage(messageId, false);
  });
}

/** Sends a message and offers "Sent · Undo" (used where you can't see the thread). */
export function sendMessageWithUndo(room: Room, senderId: string, content: string, label: string): void {
  const clientTempId = sendMessage(room, senderId, content);
  offerUndo("sent", label, () => {
    const messageId = ackedIds.get(clientTempId);
    if (messageId) {
      deleteMessage(room, messageId);
    } else {
      // Not acknowledged yet: drop it locally, and delete it if the server already took it.
      unsendOnAck.set(clientTempId, room);
      discardMessage(clientTempId);
    }
  });
}

/** Deletes that are still waiting out their undo window go through now (e.g. page closing). */
function flushPendingDeletes(): void {
  for (const { timer, commit } of [...pendingDeleteTimers.values()]) {
    clearTimeout(timer);
    commit();
  }
}

/** Adds or removes your reaction (shown immediately; the server tells everyone). */
export function setReaction(room: Room, messageId: string, userId: string, emoji: string, active: boolean): void {
  if (queryClientRef) applyReaction(queryClientRef, room, messageId, userId, emoji, active);
  relay.send({ type: "REACTION_SET", payload: { messageId, emoji, active } });
}

/** The server that owns a channel: from cache, else by loading your servers' details. */
async function findServerOfChannel(queryClient: QueryClient, channelId: string): Promise<ServerDetail | undefined> {
  const owns = (server: ServerDetail | undefined) => server?.channels.some((c) => c.id === channelId);

  for (const query of queryClient.getQueryCache().findAll({ queryKey: ["server"] })) {
    const server = query.state.data as ServerDetail | undefined;
    if (owns(server)) return server;
  }

  const servers = await queryClient.fetchQuery({ queryKey: serversKey, queryFn: api.servers, staleTime: 60_000 });
  for (const summary of servers) {
    const server = await queryClient.fetchQuery({
      queryKey: serverKey(summary.id),
      queryFn: () => api.server(summary.id),
      staleTime: 60_000,
    });
    if (owns(server)) return server;
  }
  return undefined;
}

type OpenRoom = (room: Room) => void;

/** Island + desktop notification for a channel message that @mentions you. */
async function announceMention(
  queryClient: QueryClient,
  room: Room,
  key: string,
  message: WireMessage,
  openRoom: OpenRoom
): Promise<void> {
  const server = await findServerOfChannel(queryClient, room.id).catch(() => undefined);
  const members = server
    ? await queryClient
        .fetchQuery({ queryKey: membersKey(server.id), queryFn: () => api.members(server.id), staleTime: 60_000 })
        .catch(() => [])
    : [];

  const sender = members.find((m) => m.id === message.senderId);
  const senderName = sender?.nickname || sender?.displayName || "Someone";
  const channelName = server?.channels.find((c) => c.id === room.id)?.name ?? "a channel";

  // You may have opened the channel while we were looking things up.
  const island = useIslandStore.getState();
  if (island.activeRoom === key && document.visibilityState === "visible") return;

  island.pushIncoming({
    roomKey: key,
    path: server ? `/s/${server.id}/${room.id}` : "/",
    context: `in #${channelName}`,
    senderId: message.senderId,
    senderName,
    senderAvatarUrl: sender?.avatarUrl ?? null,
    preview: plainText(message.content),
  });
  notify({
    title: `${senderName} in #${channelName}`,
    body: plainText(message.content),
    tag: key,
    icon: sender?.avatarUrl,
    onClick: () => openRoom(room),
  });
}

/** Island + desktop notification for a direct message. */
function announceDirectMessage(
  queryClient: QueryClient,
  room: Room,
  key: string,
  message: WireMessage,
  openRoom: OpenRoom
): void {
  const conversation = queryClient
    .getQueryData<ConversationSummary[]>(conversationsKey)
    ?.find((c) => c.id === room.id);
  const senderName = conversation?.participant.displayName ?? "New message";

  useIslandStore.getState().pushIncoming({
    roomKey: key,
    path: `/c/${room.id}`,
    senderId: message.senderId,
    senderName,
    senderAvatarUrl: conversation?.participant.avatarUrl ?? null,
    preview: plainText(message.content),
  });
  notify({
    title: senderName,
    body: plainText(message.content),
    tag: key,
    icon: conversation?.participant.avatarUrl,
    onClick: () => openRoom(room),
  });
}

/** Pins or mutes a room for you (shown at once; reverted if the server refuses). */
export async function setRoomPrefs(room: Room, patch: { pinned?: boolean; muted?: boolean }): Promise<void> {
  const key = roomKey(room);
  const island = useIslandStore.getState();
  const previous = island.prefs[key] ?? { pinnedAt: null, muted: false };
  island.setPrefs(key, {
    pinnedAt: patch.pinned === undefined ? previous.pinnedAt : patch.pinned ? new Date().toISOString() : null,
    muted: patch.muted ?? previous.muted,
  });

  try {
    const saved = await api.setRoomPrefs(room.type, room.id, patch);
    useIslandStore.getState().setPrefs(key, saved);
  } catch {
    useIslandStore.getState().setPrefs(key, previous);
  }
}

export function setPin(room: Room, messageId: string, pinned: boolean): void {
  if (queryClientRef) applyPin(queryClientRef, room, messageId, pinned);
  relay.send({ type: "PIN_SET", payload: { messageId, pinned } });
}

/** Make sure the socket is subscribed to a room (e.g. a brand-new DM or channel). */
export function joinRoom(room: Room): void {
  relay.send({ type: "ROOM_JOIN", payload: { roomId: room.id, roomType: room.type } });
}

/**
 * Moves your read marker in a room up to `message` (no-op if it's already
 * there). Updated locally right away; the server confirms to your other tabs.
 */
export function markRoomRead(room: Room, message: { id: string; createdAt: string }): void {
  const key = roomKey(room);
  const island = useIslandStore.getState();
  const current = island.reads[key]?.lastReadAt;
  if (current && new Date(current).getTime() >= new Date(message.createdAt).getTime()) return;

  island.setRead(key, { lastReadMessageId: message.id, lastReadAt: message.createdAt });
  relay.send({ type: "ROOM_READ", payload: { roomId: room.id, roomType: room.type, messageId: message.id } });
}

let summaryTimer: ReturnType<typeof setTimeout> | null = null;

/** Refreshes the read summary soon (coalescing bursts), e.g. for a channel we haven't mapped yet. */
export function refreshReadSummarySoon(): void {
  if (summaryTimer) return;
  summaryTimer = setTimeout(() => {
    summaryTimer = null;
    loadReadSummary();
  }, 1_000);
}

/** Marks a room unread from `messageId` (default: the newest message from someone else). */
export function markRoomUnread(room: Room, messageId?: string): void {
  relay.send({
    type: "ROOM_UNREAD",
    payload: { roomId: room.id, roomType: room.type, ...(messageId ? { messageId } : {}) },
  });
}

function loadReadSummary(): void {
  api
    .reads()
    .then((rooms) => useIslandStore.getState().applyReadSummary(rooms))
    .catch(() => {
      // Unread badges just stay session-local until the next reconnect.
    });
}

export function leaveRoom(room: Room): void {
  relay.send({ type: "ROOM_LEAVE", payload: { roomId: room.id, roomType: room.type } });
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

/** Connects the gateway and keeps caches/stores in sync. Returns a cleanup. */
export function startRealtime(
  queryClient: QueryClient,
  currentUser: { id: string; username: string },
  /** Opens a room (used when a desktop notification is clicked). */
  openRoom: (room: Room) => void,
  /** Called when you're no longer in a server, so its pages can be closed. */
  onServerGone: (serverId: string) => void
): () => void {
  const currentUserId = currentUser.id;
  const unsubscribers: (() => void)[] = [];
  queryClientRef = queryClient;
  const on: typeof relay.on = (type, handler) => {
    const off = relay.on(type, handler);
    unsubscribers.push(off);
    return off;
  };

  on("PRESENCE_SNAPSHOT", (event) => usePresenceStore.getState().upsert(event.payload.presences));
  on("PRESENCE_UPDATE", (event) => usePresenceStore.getState().upsert([event.payload]));

  on("TYPING_UPDATE", (event) => {
    if (event.payload.userId === currentUserId) return;
    const key = roomKey({ type: event.payload.roomType, id: event.payload.roomId });
    useTypingStore.getState().set(key, event.payload.userId, event.payload.username, event.payload.isTyping);
  });

  on("READ_UPDATE", (event) => {
    const key = roomKey({ type: event.payload.roomType, id: event.payload.roomId });
    const marker = { lastReadMessageId: event.payload.lastReadMessageId, lastReadAt: event.payload.lastReadAt };
    const island = useIslandStore.getState();
    if (event.payload.userId !== currentUserId) island.setPeerRead(key, marker);
    else if (event.payload.markedUnread) {
      island.setRead(key, marker, true);
      loadReadSummary(); // the server knows how many messages are unread now
    } else island.setRead(key, marker);
  });

  on("MESSAGE_UPDATED", (event) => {
    replaceMessage(queryClient, event.payload.message as unknown as WireMessage);
  });

  on("PIN_UPDATE", (event) => {
    const { roomType, roomId, messageId, pinned } = event.payload;
    applyPin(queryClient, { type: roomType, id: roomId }, messageId, pinned);
  });

  on("REACTION_UPDATE", (event) => {
    const { roomType, roomId, messageId, userId, emoji, active } = event.payload;
    applyReaction(queryClient, { type: roomType, id: roomId }, messageId, userId, emoji, active);
  });

  on("MESSAGE_DELETED", (event) => {
    const { roomType, roomId, messageId, threadRootId, thread } = event.payload;
    const room: Room = { type: roomType, id: roomId };
    removeMessage(queryClient, room, messageId);
    if (threadRootId && thread !== undefined) setThreadSummary(queryClient, room, threadRootId, thread, true);
    void queryClient.invalidateQueries({ queryKey: threadsKey });
  });

  on("CHANNEL_CREATED", (event) => {
    insertChannel(queryClient, event.payload.serverId, event.payload.channel as unknown as Channel);
    refreshReadSummarySoon(); // maps the channel to its server for unread badges
  });

  on("CHANNEL_UPDATED", (event) => {
    replaceChannel(queryClient, event.payload.serverId, event.payload.channel as unknown as Channel);
  });

  on("CHANNEL_DELETED", (event) => {
    removeChannel(queryClient, event.payload.serverId, event.payload.channelId);
    void queryClient.invalidateQueries({ queryKey: threadsKey });
    refreshReadSummarySoon(); // drops its unread count
  });

  const dropServer = (serverId: string) => {
    onServerGone(serverId);
    removeServer(queryClient, serverId);
    void queryClient.invalidateQueries({ queryKey: threadsKey });
    refreshReadSummarySoon();
  };

  const refreshMembers = (serverId: string) => {
    void queryClient.invalidateQueries({ queryKey: membersKey(serverId) });
    void queryClient.invalidateQueries({ queryKey: serverKey(serverId) }); // member count
  };

  /** Reloads what live events normally keep up to date, after some may have been missed. */
  const catchUp = () => {
    // Unread counts and read markers live on the server.
    loadReadSummary();

    // You may have been removed from a server without hearing about it.
    const before = queryClient.getQueryData<ServerSummary[]>(serversKey);
    void queryClient
      .invalidateQueries({ queryKey: serversKey }, { throwOnError: true })
      .then(() => {
        const now = queryClient.getQueryData<ServerSummary[]>(serversKey);
        for (const { id } of before ?? []) if (now && !now.some((s) => s.id === id)) dropServer(id);
      })
      .catch(() => {}); // couldn't load them, so we don't know

    void queryClient.invalidateQueries({ queryKey: conversationsKey });
    void queryClient.invalidateQueries({ queryKey: ["server"] });
    void queryClient.invalidateQueries({ queryKey: ["members"] });
    // Open rooms reload now; others when you next open them.
    void queryClient.invalidateQueries({ queryKey: ["messages"] });
    void queryClient.invalidateQueries({ queryKey: ["thread"] });
    void queryClient.invalidateQueries({ queryKey: threadsKey });
    void queryClient.invalidateQueries({ queryKey: ["mentions"] });
    void queryClient.invalidateQueries({ queryKey: ["pins"] });
  };

  // The gateway may have missed events, though our own connection never dropped.
  let resyncTimer: ReturnType<typeof setTimeout> | null = null;
  on("RESYNC", () => {
    resyncTimer ??= setTimeout(() => {
      resyncTimer = null;
      catchUp();
    }, Math.random() * RESYNC_SPREAD_MS);
  });
  unsubscribers.push(() => {
    if (resyncTimer) clearTimeout(resyncTimer);
  });

  on("SERVER_DELETED", (event) => dropServer(event.payload.serverId));

  on("MEMBER_REMOVED", (event) => {
    const { serverId, userId, kicked } = event.payload;
    if (userId !== currentUserId) {
      refreshMembers(serverId);
      return;
    }
    const server = queryClient.getQueryData<ServerSummary[]>(serversKey)?.find((s) => s.id === serverId);
    dropServer(serverId);
    if (kicked) useIslandStore.getState().showFlash({ kind: "kicked", serverName: server?.name ?? "a server" });
  });

  on("MEMBER_UPDATED", (event) => {
    const { serverId, userId, role } = event.payload;
    setMemberRole(queryClient, serverId, userId, role);
    if (userId !== currentUserId) return;
    // Your own role decides what the server's page offers (and whether you see the invite code).
    void queryClient.invalidateQueries({ queryKey: serverKey(serverId) });
    void queryClient.invalidateQueries({ queryKey: serversKey });
  });

  on("MEMBER_ADDED", (event) => {
    const { serverId, userId } = event.payload;
    if (userId !== currentUserId) {
      refreshMembers(serverId);
      return;
    }
    // Joined or created on another device.
    void queryClient.invalidateQueries({ queryKey: serversKey });
    refreshReadSummarySoon();
  });

  on("MESSAGE_ACK", (event) => {
    const { clientTempId } = event.payload;
    clearAckTimer(clientTempId);
    ackedIds.set(clientTempId, event.payload.message.id);
    setTimeout(() => ackedIds.delete(clientTempId), UNDO_MS + 1_000);

    const unsendRoom = unsendOnAck.get(clientTempId);
    if (unsendRoom) {
      unsendOnAck.delete(clientTempId);
      useOutboxStore.getState().remove(clientTempId);
      deleteMessage(unsendRoom, event.payload.message.id);
      return;
    }

    insertMessage(queryClient, event.payload.message as unknown as WireMessage);
    useOutboxStore.getState().remove(clientTempId);
  });

  on("MESSAGE_NEW", (event) => {
    const message = event.payload.message as unknown as WireMessage;
    const room = roomOfMessage(message);
    if (!room) return;
    const key = roomKey(room);

    insertMessage(queryClient, message);
    if (message.threadRootId) {
      if (event.payload.thread) setThreadSummary(queryClient, room, message.threadRootId, event.payload.thread);
      void queryClient.invalidateQueries({ queryKey: threadsKey });
    }

    if (message.senderId === currentUserId) {
      // Sent from this tab (ACK may not have arrived yet) or another tab/device.
      if (event.payload.clientTempId) {
        clearAckTimer(event.payload.clientTempId);
        useOutboxStore.getState().remove(event.payload.clientTempId);
      }
      return;
    }

    // A message arriving ends that person's typing indicator.
    useTypingStore.getState().set(key, message.senderId, "", false);
    useFocusStore.getState().record(key);

    const island = useIslandStore.getState();
    const visible = document.visibilityState === "visible";
    if (island.activeRoom === key && visible) return;

    const mentionsMe = mentions(message.content, currentUser.username);
    island.markUnread(key, mentionsMe);
    if (mentionsMe) void queryClient.invalidateQueries({ queryKey: ["mentions"] });
    if (room.type === "CHANNEL" && !island.channelServers[key]) refreshReadSummarySoon();

    if (room.type === "CHANNEL") {
      // Someone new in a channel (joined after we loaded the member list).
      for (const query of queryClient.getQueryCache().findAll({ queryKey: ["members"] })) {
        const members = query.state.data as { id: string }[] | undefined;
        if (members && !members.some((m) => m.id === message.senderId)) {
          void queryClient.invalidateQueries({ queryKey: query.queryKey });
        }
      }

      // Channels are quiet unless you're @mentioned (which also breaks through mute).
      if (!mentionsMe) return;
      if (usePresenceStore.getState().self === "DND") return;
      void announceMention(queryClient, room, key, message, openRoom);
      return;
    }

    if (usePresenceStore.getState().self === "DND") return;
    // Muted DMs count as unread but stay quiet, unless they @mention you.
    if (island.prefs[key]?.muted && !mentionsMe) return;
    announceDirectMessage(queryClient, room, key, message, openRoom);
  });

  on("ERROR", (event) => {
    if (event.payload.code === "FORBIDDEN" || event.payload.code === "NOT_FOUND") {
      // An edit or delete was refused: our optimistic copy may be wrong, so resync open rooms.
      void queryClient.invalidateQueries({ queryKey: ["messages"] });
      void queryClient.invalidateQueries({ queryKey: ["thread"] });
      return;
    }
    if (event.payload.code !== "RATE_LIMITED") return;
    useIslandStore.getState().showFlash({ kind: "rate-limited" });

    // Errors carry no correlation id; the newest in-flight message is the likely culprit.
    const inFlight = Object.values(useOutboxStore.getState().items)
      .filter((item) => item.status === "sending")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const newest = inFlight[0];
    if (newest) {
      clearAckTimer(newest.clientTempId);
      useOutboxStore.getState().setStatus(newest.clientTempId, "failed");
    }
  });

  unsubscribers.push(
    relay.onOpen((reconnected) => {
      // Restore the chosen presence (the server resets it to ONLINE on connect).
      const self = usePresenceStore.getState().self;
      if (self !== "ONLINE") relay.send({ type: "PRESENCE_SET", payload: { status: self } });

      const active = useIslandStore.getState().activeRoom;
      const [activeType, activeId] = active ? (active.split(":") as [Room["type"], string]) : [];
      const activeRoom = activeType && activeId ? { type: activeType, id: activeId } : null;
      if (activeRoom) joinRoom(activeRoom);

      // Flush anything written while disconnected (same clientTempId ⇒ no duplicates).
      const pending = Object.values(useOutboxStore.getState().items).filter(
        (item) => item.status !== "failed"
      );
      pending.forEach(transmit);

      if (reconnected) {
        catchUp();
        useIslandStore.getState().showFlash({ kind: "restored", sent: pending.length });
      } else {
        loadReadSummary();
      }
    })
  );

  // Unsent messages survive a reload: restore them (anything mid-flight is
  // re-sent with the same clientTempId, which the server deduplicates).
  const saved = loadSession<Record<string, OutboxItem>>(currentUserId, "outbox", {});
  for (const item of Object.values(saved)) {
    useOutboxStore.getState().put({ ...item, status: item.status === "failed" ? "failed" : "queued" });
  }
  unsubscribers.push(
    useOutboxStore.subscribe((state) => saveSession(currentUserId, "outbox", state.items))
  );

  const pruneTimer = setInterval(() => useTypingStore.getState().prune(), 1_000);
  checkFocusExpiry();
  const focusTimer = setInterval(checkFocusExpiry, 10_000);
  window.addEventListener("pagehide", flushPendingDeletes);
  unsubscribers.push(() => window.removeEventListener("pagehide", flushPendingDeletes));

  relay.start();

  return () => {
    clearInterval(pruneTimer);
    clearInterval(focusTimer);
    flushPendingDeletes();
    if (summaryTimer) clearTimeout(summaryTimer);
    summaryTimer = null;
    queryClientRef = null;
    unsubscribers.forEach((off) => off());
    relay.stop();
    ackTimers.forEach((timer) => clearTimeout(timer));
    ackTimers.clear();
    typingRoom = null;
    usePresenceStore.getState().reset();
    useTypingStore.getState().reset();
    useOutboxStore.getState().reset();
    useIslandStore.getState().reset();
  };
}
