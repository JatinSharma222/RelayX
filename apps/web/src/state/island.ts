import { create } from "zustand";

/**
 * The Island shows one live activity at a time. Connection and failed-send
 * states are derived from the connection / outbox stores; this store holds
 * activities that are *events* (incoming DMs, short flashes) plus which room
 * is open and unread counts for the others.
 */

export type IncomingActivity = {
  conversationId: string;
  senderName: string;
  senderAvatarUrl: string | null;
  senderId: string;
  preview: string;
  /** Messages merged into this activity ("+N more"). */
  count: number;
  /** Bumped on every update so timers restart. */
  version: number;
};

export type FlashActivity =
  | { kind: "restored"; sent: number; version: number }
  | { kind: "rate-limited"; version: number };

type IslandStore = {
  incoming: IncomingActivity | null;
  flash: FlashActivity | null;
  /** `roomKey` of the room currently open, if any. */
  activeRoom: string | null;
  /** Unread messages per `roomKey`, counted since this session connected. */
  unread: Record<string, number>;

  pushIncoming: (activity: Omit<IncomingActivity, "count" | "version">) => void;
  clearIncoming: () => void;
  showFlash: (flash: { kind: "restored"; sent: number } | { kind: "rate-limited" }) => void;
  clearFlash: () => void;
  setActiveRoom: (roomKey: string | null) => void;
  markUnread: (roomKey: string) => void;
  reset: () => void;
};

let version = 0;

export const useIslandStore = create<IslandStore>((set) => ({
  incoming: null,
  flash: null,
  activeRoom: null,
  unread: {},

  pushIncoming: (activity) =>
    set((state) => ({
      incoming: {
        ...activity,
        count: (state.incoming?.count ?? 0) + 1,
        version: ++version,
      },
    })),
  clearIncoming: () => set({ incoming: null }),

  showFlash: (flash) => set({ flash: { ...flash, version: ++version } }),
  clearFlash: () => set({ flash: null }),

  setActiveRoom: (roomKey) =>
    set((state) => {
      const unread = { ...state.unread };
      if (roomKey) delete unread[roomKey];
      return {
        activeRoom: roomKey,
        unread,
        // Opening the conversation the Island is announcing resolves it.
        incoming:
          state.incoming && roomKey === `CONVERSATION:${state.incoming.conversationId}`
            ? null
            : state.incoming,
      };
    }),

  markUnread: (roomKey) =>
    set((state) => ({ unread: { ...state.unread, [roomKey]: (state.unread[roomKey] ?? 0) + 1 } })),

  reset: () => set({ incoming: null, flash: null, unread: {} }),
}));

export function useUnread(roomKey: string): number {
  return useIslandStore((state) => state.unread[roomKey] ?? 0);
}
