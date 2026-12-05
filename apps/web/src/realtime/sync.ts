import type { QueryClient } from "@tanstack/react-query";

import type { ConversationSummary, WireMessage } from "@/lib/api";
import { conversationsKey, insertMessage, messagesKey } from "@/lib/queries";
import { useIslandStore } from "@/state/island";
import {
  useOutboxStore,
  usePresenceStore,
  useTypingStore,
  type OutboxItem,
  type SelfStatus,
} from "@/state/live";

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
      roomId: item.conversationId,
      roomType: "CONVERSATION",
      content: item.content,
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

export function sendMessage(conversationId: string, senderId: string, content: string): void {
  const item: OutboxItem = {
    clientTempId: crypto.randomUUID(),
    conversationId,
    senderId,
    content,
    createdAt: new Date().toISOString(),
    status: "queued",
  };

  useOutboxStore.getState().put(item);
  stopTyping(conversationId);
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

let typingRoom: string | null = null;
let lastTypingSentAt = 0;

/** Call on every keystroke; throttled to one event per few seconds. */
export function notifyTyping(conversationId: string): void {
  const now = Date.now();
  if (typingRoom === conversationId && now - lastTypingSentAt < TYPING_REFRESH_MS) return;

  if (typingRoom && typingRoom !== conversationId) stopTyping(typingRoom);

  const sent = relay.send({
    type: "TYPING_UPDATE",
    payload: { roomId: conversationId, roomType: "CONVERSATION", isTyping: true },
  });

  if (sent) {
    typingRoom = conversationId;
    lastTypingSentAt = now;
  }
}

export function stopTyping(conversationId: string): void {
  if (typingRoom !== conversationId) return;
  typingRoom = null;
  lastTypingSentAt = 0;
  relay.send({
    type: "TYPING_UPDATE",
    payload: { roomId: conversationId, roomType: "CONVERSATION", isTyping: false },
  });
}

export function setSelfStatus(status: SelfStatus): void {
  usePresenceStore.getState().setSelf(status);
  relay.send({ type: "PRESENCE_SET", payload: { status } });
}

/** Make sure the socket is subscribed to a conversation (e.g. a brand-new DM). */
export function joinConversation(conversationId: string): void {
  relay.send({ type: "ROOM_JOIN", payload: { roomId: conversationId, roomType: "CONVERSATION" } });
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

/** Connects the gateway and keeps caches/stores in sync. Returns a cleanup. */
export function startRealtime(queryClient: QueryClient, currentUserId: string): () => void {
  const unsubscribers: (() => void)[] = [];
  const on: typeof relay.on = (type, handler) => {
    const off = relay.on(type, handler);
    unsubscribers.push(off);
    return off;
  };

  on("PRESENCE_SNAPSHOT", (event) => usePresenceStore.getState().upsert(event.payload.presences));
  on("PRESENCE_UPDATE", (event) => usePresenceStore.getState().upsert([event.payload]));

  on("TYPING_UPDATE", (event) => {
    if (event.payload.userId === currentUserId) return;
    useTypingStore
      .getState()
      .set(event.payload.roomId, event.payload.userId, event.payload.username, event.payload.isTyping);
  });

  on("MESSAGE_ACK", (event) => {
    clearAckTimer(event.payload.clientTempId);
    insertMessage(queryClient, event.payload.message as unknown as WireMessage);
    useOutboxStore.getState().remove(event.payload.clientTempId);
  });

  on("MESSAGE_NEW", (event) => {
    if (event.payload.roomType !== "CONVERSATION") return;
    const message = event.payload.message as unknown as WireMessage;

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
    useTypingStore.getState().set(event.payload.roomId, message.senderId, "", false);

    const island = useIslandStore.getState();
    const visible = document.visibilityState === "visible";
    if (island.activeConversationId === event.payload.roomId && visible) return;
    if (usePresenceStore.getState().self === "DND") return;

    const conversation = queryClient
      .getQueryData<ConversationSummary[]>(conversationsKey)
      ?.find((c) => c.id === event.payload.roomId);

    island.pushIncoming({
      conversationId: event.payload.roomId,
      senderId: message.senderId,
      senderName: conversation?.participant.displayName ?? "New message",
      senderAvatarUrl: conversation?.participant.avatarUrl ?? null,
      preview: message.content,
    });
  });

  on("ERROR", (event) => {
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

      const active = useIslandStore.getState().activeConversationId;
      if (active) joinConversation(active);

      // Flush anything written while disconnected (same clientTempId ⇒ no duplicates).
      const pending = Object.values(useOutboxStore.getState().items).filter(
        (item) => item.status !== "failed"
      );
      pending.forEach(transmit);

      if (reconnected) {
        // Catch up on anything we missed while away.
        void queryClient.invalidateQueries({ queryKey: conversationsKey });
        if (active) void queryClient.invalidateQueries({ queryKey: messagesKey(active) });
        useIslandStore.getState().showFlash({ kind: "restored", sent: pending.length });
      }
    })
  );

  const pruneTimer = setInterval(() => useTypingStore.getState().prune(), 1_000);

  relay.start();

  return () => {
    clearInterval(pruneTimer);
    unsubscribers.forEach((off) => off());
    relay.stop();
    ackTimers.forEach((timer) => clearTimeout(timer));
    ackTimers.clear();
    typingRoom = null;
    usePresenceStore.getState().reset();
    useTypingStore.getState().reset();
    useOutboxStore.getState().reset();
    useIslandStore.setState({ incoming: null, flash: null });
  };
}
