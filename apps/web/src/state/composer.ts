import { create } from "zustand";
import type { ReplyPreview } from "@repo/shared";

export type EditTarget = { messageId: string; content: string };

/** Per-room composer modes (keyed by `roomKey`). Editing and replying exclude each other. */
type ComposerStore = {
  editing: Record<string, EditTarget | undefined>;
  replying: Record<string, ReplyPreview | undefined>;
  startEdit: (roomKey: string, target: EditTarget) => void;
  cancelEdit: (roomKey: string) => void;
  startReply: (roomKey: string, target: ReplyPreview) => void;
  cancelReply: (roomKey: string) => void;
};

export const useComposerStore = create<ComposerStore>((set) => ({
  editing: {},
  replying: {},
  startEdit: (roomKey, target) =>
    set((state) => ({
      editing: { ...state.editing, [roomKey]: target },
      replying: { ...state.replying, [roomKey]: undefined },
    })),
  cancelEdit: (roomKey) => set((state) => ({ editing: { ...state.editing, [roomKey]: undefined } })),
  startReply: (roomKey, target) =>
    set((state) => ({
      replying: { ...state.replying, [roomKey]: target },
      editing: { ...state.editing, [roomKey]: undefined },
    })),
  cancelReply: (roomKey) => set((state) => ({ replying: { ...state.replying, [roomKey]: undefined } })),
}));
