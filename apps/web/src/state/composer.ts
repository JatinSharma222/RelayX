import { create } from "zustand";

export type EditTarget = { messageId: string; content: string };

/** Per-room composer edit mode (keyed by `roomKey`). Replies go through threads. */
type ComposerStore = {
  editing: Record<string, EditTarget | undefined>;
  startEdit: (roomKey: string, target: EditTarget) => void;
  cancelEdit: (roomKey: string) => void;
};

export const useComposerStore = create<ComposerStore>((set) => ({
  editing: {},
  startEdit: (roomKey, target) => set((state) => ({ editing: { ...state.editing, [roomKey]: target } })),
  cancelEdit: (roomKey) => set((state) => ({ editing: { ...state.editing, [roomKey]: undefined } })),
}));
