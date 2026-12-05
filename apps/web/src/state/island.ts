import { create } from "zustand";

/**
 * The Island shows one live activity at a time. Connection and failed-send
 * states are derived from the connection / outbox stores; this store only
 * holds activities that are *events*: incoming messages and short flashes.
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
  /** Conversation currently open in the thread view. */
  activeConversationId: string | null;

  pushIncoming: (activity: Omit<IncomingActivity, "count" | "version">) => void;
  clearIncoming: () => void;
  showFlash: (flash: { kind: "restored"; sent: number } | { kind: "rate-limited" }) => void;
  clearFlash: () => void;
  setActiveConversation: (conversationId: string | null) => void;
};

let version = 0;

export const useIslandStore = create<IslandStore>((set) => ({
  incoming: null,
  flash: null,
  activeConversationId: null,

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

  setActiveConversation: (conversationId) =>
    set((state) => ({
      activeConversationId: conversationId,
      // Opening the conversation the Island is announcing resolves it.
      incoming: state.incoming?.conversationId === conversationId ? null : state.incoming,
    })),
}));
