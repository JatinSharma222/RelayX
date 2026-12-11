import { create } from "zustand";

import type { RoomReadSummary } from "@/lib/api";

/**
 * The Island shows one live activity at a time. Connection and failed-send
 * states are derived from the connection / outbox stores; this store holds
 * activities that are *events* (incoming DMs, short flashes) plus which room
 * is open and unread counts for the others.
 */

export type IncomingActivity = {
  /** `roomKey` of the room the message arrived in. */
  roomKey: string;
  /** Where "open" goes. */
  path: string;
  /** e.g. "in #general" for channel mentions; absent for DMs. */
  context?: string;
  senderName: string;
  senderAvatarUrl: string | null;
  senderId: string;
  preview: string;
  /** Messages merged into this activity ("+N more"). */
  count: number;
  /** Bumped on every update so timers restart. */
  version: number;
};

/** "Message deleted · Undo" / "Sent to Bob · Undo" — `token` identifies the undo action. */
export type UndoActivity = { kind: "deleted" | "sent"; label: string; token: string; version: number };

export type FlashActivity =
  | { kind: "restored"; sent: number; version: number }
  | { kind: "rate-limited"; version: number }
  /** An owner or admin removed you from a server. */
  | { kind: "kicked"; serverName: string; version: number }
  | { kind: "notice"; text: string; version: number };

export type ReadMarker = { lastReadMessageId: string | null; lastReadAt: string | null };
export type RoomPrefs = { pinnedAt: string | null; muted: boolean };

const NO_PREFS: RoomPrefs = { pinnedAt: null, muted: false };

type IslandStore = {
  incoming: IncomingActivity | null;
  flash: FlashActivity | null;
  undo: UndoActivity | null;
  /** Messages hidden while their delete can still be undone. */
  pendingDeletes: Record<string, true>;
  /** `roomKey` of the room currently open, if any. */
  activeRoom: string | null;
  /** Unread messages per `roomKey` (seeded from the server, then counted live). */
  unread: Record<string, number>;
  /** Of the unread messages, how many @mention you, per `roomKey`. */
  mentions: Record<string, number>;
  /** How far *you* have read, per `roomKey`. */
  reads: Record<string, ReadMarker>;
  /** How far the other participant has read, per conversation `roomKey`. */
  peerReads: Record<string, ReadMarker>;
  /** True once the server's read summary has arrived. */
  readsLoaded: boolean;
  /** Channel `roomKey` → server id (from the read summary), for per-server unread dots. */
  channelServers: Record<string, string>;
  /** Your pin / mute choice per `roomKey`. */
  prefs: Record<string, RoomPrefs>;

  pushIncoming: (activity: Omit<IncomingActivity, "count" | "version">) => void;
  clearIncoming: () => void;
  showFlash: (
    flash:
      | { kind: "restored"; sent: number }
      | { kind: "rate-limited" }
      | { kind: "kicked"; serverName: string }
      | { kind: "notice"; text: string }
  ) => void;
  clearFlash: () => void;
  showUndo: (undo: Omit<UndoActivity, "version">) => void;
  clearUndo: (token?: string) => void;
  hideMessage: (messageId: string, hidden: boolean) => void;
  setActiveRoom: (roomKey: string | null) => void;
  markUnread: (roomKey: string, mentioned?: boolean) => void;
  applyReadSummary: (rooms: RoomReadSummary[]) => void;
  /** `force` lets the marker move back (mark as unread). */
  setRead: (roomKey: string, marker: ReadMarker, force?: boolean) => void;
  setPeerRead: (roomKey: string, marker: ReadMarker) => void;
  setPrefs: (roomKey: string, prefs: RoomPrefs) => void;
  reset: () => void;
};

let version = 0;

export const useIslandStore = create<IslandStore>((set) => ({
  incoming: null,
  flash: null,
  undo: null,
  pendingDeletes: {},
  activeRoom: null,
  unread: {},
  mentions: {},
  reads: {},
  peerReads: {},
  readsLoaded: false,
  channelServers: {},
  prefs: {},

  pushIncoming: (activity) =>
    set((state) => ({
      incoming: {
        ...activity,
        // "+N more" only counts messages from the same room.
        count: state.incoming?.roomKey === activity.roomKey ? state.incoming.count + 1 : 1,
        version: ++version,
      },
    })),
  clearIncoming: () => set({ incoming: null }),

  showFlash: (flash) => set({ flash: { ...flash, version: ++version } }),
  clearFlash: () => set({ flash: null }),

  showUndo: (undo) => set({ undo: { ...undo, version: ++version } }),
  clearUndo: (token) => set((state) => (!token || state.undo?.token === token ? { undo: null } : state)),
  hideMessage: (messageId, hidden) =>
    set((state) => {
      const pendingDeletes = { ...state.pendingDeletes };
      if (hidden) pendingDeletes[messageId] = true;
      else delete pendingDeletes[messageId];
      return { pendingDeletes };
    }),

  setActiveRoom: (roomKey) =>
    set((state) => {
      const unread = { ...state.unread };
      const mentions = { ...state.mentions };
      if (roomKey) {
        delete unread[roomKey];
        delete mentions[roomKey];
      }
      return {
        activeRoom: roomKey,
        unread,
        mentions,
        // Opening the conversation the Island is announcing resolves it.
        incoming:
          state.incoming && roomKey === state.incoming.roomKey
            ? null
            : state.incoming,
      };
    }),

  markUnread: (roomKey, mentioned = false) =>
    set((state) => ({
      unread: { ...state.unread, [roomKey]: (state.unread[roomKey] ?? 0) + 1 },
      mentions: mentioned ? { ...state.mentions, [roomKey]: (state.mentions[roomKey] ?? 0) + 1 } : state.mentions,
    })),

  applyReadSummary: (rooms) =>
    set((state) => {
      const unread: Record<string, number> = {};
      const mentions: Record<string, number> = {};
      const reads: Record<string, ReadMarker> = { ...state.reads };
      const peerReads: Record<string, ReadMarker> = { ...state.peerReads };
      const channelServers: Record<string, string> = {};
      const prefs: Record<string, RoomPrefs> = {};

      for (const room of rooms) {
        const key = `${room.roomType}:${room.roomId}`;
        if (room.unreadCount > 0 && key !== state.activeRoom) unread[key] = room.unreadCount;
        if (room.mentionCount > 0 && key !== state.activeRoom) mentions[key] = room.mentionCount;
        if (room.serverId) channelServers[key] = room.serverId;
        if (room.pinnedAt || room.muted) prefs[key] = { pinnedAt: room.pinnedAt, muted: room.muted };
        if (isNewer(room.lastReadAt, reads[key]?.lastReadAt)) {
          reads[key] = { lastReadMessageId: room.lastReadMessageId, lastReadAt: room.lastReadAt };
        }
        if (room.peerLastReadAt && isNewer(room.peerLastReadAt, peerReads[key]?.lastReadAt)) {
          peerReads[key] = { lastReadMessageId: room.peerLastReadMessageId ?? null, lastReadAt: room.peerLastReadAt };
        }
      }

      return { unread, mentions, reads, peerReads, channelServers, prefs, readsLoaded: true };
    }),

  setRead: (roomKey, marker, force = false) =>
    set((state) => {
      if (force) return { reads: { ...state.reads, [roomKey]: marker } };
      if (!isNewer(marker.lastReadAt, state.reads[roomKey]?.lastReadAt)) return state;
      const unread = { ...state.unread };
      const mentions = { ...state.mentions };
      delete unread[roomKey];
      delete mentions[roomKey];
      return { reads: { ...state.reads, [roomKey]: marker }, unread, mentions };
    }),

  setPrefs: (roomKey, prefs) => set((state) => ({ prefs: { ...state.prefs, [roomKey]: prefs } })),

  setPeerRead: (roomKey, marker) =>
    set((state) =>
      isNewer(marker.lastReadAt, state.peerReads[roomKey]?.lastReadAt)
        ? { peerReads: { ...state.peerReads, [roomKey]: marker } }
        : state
    ),

  reset: () =>
    set({
      incoming: null,
      flash: null,
      undo: null,
      pendingDeletes: {},
      unread: {},
      mentions: {},
      reads: {},
      peerReads: {},
      channelServers: {},
      prefs: {},
      readsLoaded: false,
    }),
}));

function isNewer(next: string | null | undefined, current: string | null | undefined): boolean {
  if (!next) return false;
  if (!current) return true;
  return new Date(next).getTime() > new Date(current).getTime();
}

/** Whether any (unmuted) channel of the server has unread messages. */
export function useServerHasUnread(serverId: string): boolean {
  return useIslandStore((state) => {
    for (const [key, count] of Object.entries(state.unread)) {
      if (count > 0 && state.channelServers[key] === serverId && !state.prefs[key]?.muted) return true;
    }
    return false;
  });
}

/** @mentions of you across a server's channels (muted ones included: mentions always count). */
export function useServerMentions(serverId: string): number {
  return useIslandStore((state) => {
    let total = 0;
    for (const [key, count] of Object.entries(state.mentions)) {
      if (state.channelServers[key] === serverId) total += count;
    }
    return total;
  });
}

export function useMentionCount(roomKey: string): number {
  return useIslandStore((state) => state.mentions[roomKey] ?? 0);
}

export function useTotalMentions(): number {
  return useIslandStore((state) => Object.values(state.mentions).reduce((sum, n) => sum + n, 0));
}

export function useRoomPrefs(roomKey: string): RoomPrefs {
  return useIslandStore((state) => state.prefs[roomKey] ?? NO_PREFS);
}

/** Total unread across rooms you haven't muted. */
export function selectAudibleUnread(state: { unread: Record<string, number>; prefs: Record<string, RoomPrefs> }): number {
  let sum = 0;
  for (const [key, count] of Object.entries(state.unread)) if (!state.prefs[key]?.muted) sum += count;
  return sum;
}

export function useUnread(roomKey: string): number {
  return useIslandStore((state) => state.unread[roomKey] ?? 0);
}
