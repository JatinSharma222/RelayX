import { useSyncExternalStore } from "react";
import { create } from "zustand";
import type { PresenceStatus, ReplyPreview, UserPresence } from "@repo/shared";

import type { Room } from "@/lib/queries";
import { relay, type ConnectionState } from "@/realtime/relay-client";

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

export function useConnection(): ConnectionState {
  return useSyncExternalStore(
    (listener) => relay.subscribe(listener),
    () => relay.getState()
  );
}

// ---------------------------------------------------------------------------
// Presence
// ---------------------------------------------------------------------------

export type SelfStatus = Exclude<PresenceStatus, "OFFLINE">;

const SELF_STATUS_KEY = "relayx:status";

function readSavedStatus(): SelfStatus {
  try {
    const saved = localStorage.getItem(SELF_STATUS_KEY);
    if (saved === "IDLE" || saved === "DND") return saved;
  } catch {
    /* storage unavailable */
  }
  return "ONLINE";
}

type PresenceStore = {
  byUser: Record<string, UserPresence>;
  /** The status the current user chose for themselves. */
  self: SelfStatus;
  upsert: (presences: UserPresence[]) => void;
  setSelf: (status: SelfStatus) => void;
  reset: () => void;
};

export const usePresenceStore = create<PresenceStore>((set) => ({
  byUser: {},
  self: readSavedStatus(),
  upsert: (presences) =>
    set((state) => {
      const byUser = { ...state.byUser };
      for (const presence of presences) byUser[presence.userId] = presence;
      return { byUser };
    }),
  setSelf: (status) => {
    try {
      localStorage.setItem(SELF_STATUS_KEY, status);
    } catch {
      /* storage unavailable */
    }
    set({ self: status });
  },
  reset: () => set({ byUser: {} }),
}));

export function usePresence(userId: string | undefined): UserPresence | undefined {
  return usePresenceStore((state) => (userId ? state.byUser[userId] : undefined));
}

// ---------------------------------------------------------------------------
// Typing (incoming)
// ---------------------------------------------------------------------------

/** Server stops typing after 5s without a refresh; allow a little slack. */
const TYPING_TTL_MS = 6_000;

type Typist = { username: string; expiresAt: number };

type TypingStore = {
  byRoom: Record<string, Record<string, Typist>>;
  set: (roomId: string, userId: string, username: string, isTyping: boolean) => void;
  prune: () => void;
  reset: () => void;
};

export const useTypingStore = create<TypingStore>((set, get) => ({
  byRoom: {},
  set: (roomId, userId, username, isTyping) =>
    set((state) => {
      const room = { ...state.byRoom[roomId] };
      if (isTyping) room[userId] = { username, expiresAt: Date.now() + TYPING_TTL_MS };
      else delete room[userId];
      return { byRoom: { ...state.byRoom, [roomId]: room } };
    }),
  prune: () => {
    const now = Date.now();
    const { byRoom } = get();
    let changed = false;
    const next: TypingStore["byRoom"] = {};

    for (const [roomId, room] of Object.entries(byRoom)) {
      const kept: Record<string, Typist> = {};
      for (const [userId, typist] of Object.entries(room)) {
        if (typist.expiresAt > now) kept[userId] = typist;
        else changed = true;
      }
      next[roomId] = kept;
    }

    if (changed) set({ byRoom: next });
  },
  reset: () => set({ byRoom: {} }),
}));

const NO_TYPISTS: string[] = [];

/** Usernames currently typing in a room (keyed by `roomKey`). */
export function useTypists(roomId: string | undefined): string[] {
  const room = useTypingStore((state) => (roomId ? state.byRoom[roomId] : undefined));
  if (!room) return NO_TYPISTS;
  const names = Object.values(room).map((typist) => typist.username);
  return names.length ? names : NO_TYPISTS;
}

// ---------------------------------------------------------------------------
// Outbox (outgoing messages not yet acknowledged)
// ---------------------------------------------------------------------------

export type OutboxItem = {
  clientTempId: string;
  room: Room;
  senderId: string;
  content: string;
  createdAt: string;
  replyTo?: ReplyPreview | null;
  /** queued: waiting for a connection · sending: sent, awaiting ACK · failed: needs retry */
  status: "queued" | "sending" | "failed";
};

type OutboxStore = {
  items: Record<string, OutboxItem>;
  put: (item: OutboxItem) => void;
  setStatus: (clientTempId: string, status: OutboxItem["status"]) => void;
  remove: (clientTempId: string) => void;
  reset: () => void;
};

export const useOutboxStore = create<OutboxStore>((set) => ({
  items: {},
  put: (item) => set((state) => ({ items: { ...state.items, [item.clientTempId]: item } })),
  setStatus: (clientTempId, status) =>
    set((state) => {
      const item = state.items[clientTempId];
      if (!item || item.status === status) return state;
      return { items: { ...state.items, [clientTempId]: { ...item, status } } };
    }),
  remove: (clientTempId) =>
    set((state) => {
      if (!state.items[clientTempId]) return state;
      const { [clientTempId]: _, ...items } = state.items;
      return { items };
    }),
  reset: () => set({ items: {} }),
}));
