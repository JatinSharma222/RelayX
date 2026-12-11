import { create } from "zustand";

/**
 * A message someone asked to see (a search result, pin or mention). The open
 * room — or the thread panel, for a reply — scrolls to it once it's on screen,
 * then clears it.
 */
export type JumpTarget = { roomKey: string; messageId: string; threadRootId?: string };

type JumpStore = {
  target: JumpTarget | null;
  jump: (target: JumpTarget) => void;
  clear: () => void;
};

export const useJumpStore = create<JumpStore>((set) => ({
  target: null,
  jump: (target) => set({ target }),
  clear: () => set({ target: null }),
}));
