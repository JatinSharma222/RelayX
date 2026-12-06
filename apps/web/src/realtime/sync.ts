import type { QueryClient } from "@tanstack/react-query";

import type { ReplyPreview } from "@repo/shared";

import { api, type ConversationSummary, type WireMessage } from "@/lib/api";
import {
  applyReaction,
  conversationsKey,
  insertMessage,
  messagesKey,
  patchMessage,
  removeMessage,
  replaceMessage,
  roomKey,
  roomOfMessage,
  type Room,
} from "@/lib/queries";
import { plainText } from "@/lib/rich-text";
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

export function sendMessage(room: Room, senderId: string, content: string, replyTo?: ReplyPreview): void {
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
  usePresenceStore.getState().setSelf(status);
  relay.send({ type: "PRESENCE_SET", payload: { status } });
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

/** Adds or removes your reaction (shown immediately; the server tells everyone). */
export function setReaction(room: Room, messageId: string, userId: string, emoji: string, active: boolean): void {
  if (queryClientRef) applyReaction(queryClientRef, room, messageId, userId, emoji, active);
  relay.send({ type: "REACTION_SET", payload: { messageId, emoji, active } });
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
  currentUserId: string,
  /** Opens a room (used when a desktop notification is clicked). */
  openRoom: (room: Room) => void
): () => void {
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
    if (event.payload.userId === currentUserId) island.setRead(key, marker);
    else island.setPeerRead(key, marker);
  });

  on("MESSAGE_UPDATED", (event) => {
    replaceMessage(queryClient, event.payload.message as unknown as WireMessage);
  });

  on("REACTION_UPDATE", (event) => {
    const { roomType, roomId, messageId, userId, emoji, active } = event.payload;
    applyReaction(queryClient, { type: roomType, id: roomId }, messageId, userId, emoji, active);
  });

  on("MESSAGE_DELETED", (event) => {
    removeMessage(queryClient, { type: event.payload.roomType, id: event.payload.roomId }, event.payload.messageId);
  });

  on("MESSAGE_ACK", (event) => {
    clearAckTimer(event.payload.clientTempId);
    insertMessage(queryClient, event.payload.message as unknown as WireMessage);
    useOutboxStore.getState().remove(event.payload.clientTempId);
  });

  on("MESSAGE_NEW", (event) => {
    const message = event.payload.message as unknown as WireMessage;
    const room = roomOfMessage(message);
    if (!room) return;
    const key = roomKey(room);

    insertMessage(queryClient, message);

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

    const island = useIslandStore.getState();
    const visible = document.visibilityState === "visible";
    if (island.activeRoom === key && visible) return;

    island.markUnread(key);

    if (room.type === "CHANNEL") {
      // Someone new in a channel (joined after we loaded the member list).
      for (const query of queryClient.getQueryCache().findAll({ queryKey: ["members"] })) {
        const members = query.state.data as { id: string }[] | undefined;
        if (members && !members.some((m) => m.id === message.senderId)) {
          void queryClient.invalidateQueries({ queryKey: query.queryKey });
        }
      }
      return; // The Island only announces direct messages.
    }

    if (usePresenceStore.getState().self === "DND") return;

    const conversation = queryClient
      .getQueryData<ConversationSummary[]>(conversationsKey)
      ?.find((c) => c.id === room.id);

    const senderName = conversation?.participant.displayName ?? "New message";
    island.pushIncoming({
      conversationId: room.id,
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
  });

  on("ERROR", (event) => {
    if (event.payload.code === "FORBIDDEN" || event.payload.code === "NOT_FOUND") {
      // An edit or delete was refused: our optimistic copy may be wrong, so resync open rooms.
      void queryClient.invalidateQueries({ queryKey: ["messages"] });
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

      // Unread counts and read markers live on the server; refresh them on every connect.
      loadReadSummary();

      // Flush anything written while disconnected (same clientTempId ⇒ no duplicates).
      const pending = Object.values(useOutboxStore.getState().items).filter(
        (item) => item.status !== "failed"
      );
      pending.forEach(transmit);

      if (reconnected) {
        // Catch up on anything we missed while away.
        void queryClient.invalidateQueries({ queryKey: conversationsKey });
        void queryClient.invalidateQueries({ queryKey: ["members"] });
        if (activeRoom) void queryClient.invalidateQueries({ queryKey: messagesKey(activeRoom) });
        useIslandStore.getState().showFlash({ kind: "restored", sent: pending.length });
      }
    })
  );

  const pruneTimer = setInterval(() => useTypingStore.getState().prune(), 1_000);

  relay.start();

  return () => {
    clearInterval(pruneTimer);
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
