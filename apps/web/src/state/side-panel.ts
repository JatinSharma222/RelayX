import { create } from "zustand";

/** What the room's right-hand panel shows. */
export type SidePanel =
  | { kind: "thread"; rootId: string }
  | { kind: "pins" }
  | { kind: "members" }
  | { kind: "details" };

type SidePanelStore = {
  /** Keyed by `roomKey`; each room remembers its own panel for the session. */
  panels: Record<string, SidePanel | undefined>;
  open: (roomKey: string, panel: SidePanel) => void;
  close: (roomKey: string) => void;
  /** Opens `panel`, or closes it if that same panel is already open. */
  toggle: (roomKey: string, panel: SidePanel) => void;
};

function samePanel(a: SidePanel | undefined, b: SidePanel): boolean {
  if (!a || a.kind !== b.kind) return false;
  return a.kind !== "thread" || b.kind !== "thread" || a.rootId === b.rootId;
}

export const useSidePanelStore = create<SidePanelStore>((set) => ({
  panels: {},
  open: (roomKey, panel) => set((state) => ({ panels: { ...state.panels, [roomKey]: panel } })),
  close: (roomKey) => set((state) => ({ panels: { ...state.panels, [roomKey]: undefined } })),
  toggle: (roomKey, panel) =>
    set((state) => ({
      panels: { ...state.panels, [roomKey]: samePanel(state.panels[roomKey], panel) ? undefined : panel },
    })),
}));

/** Closes the room's panel if it's on top of the messages (phones, narrow rooms) rather than beside them. */
export function closeCoveringPanel(roomKey: string): void {
  const panel = document.querySelector("[data-side-panel]");
  if (panel && getComputedStyle(panel).position === "absolute") useSidePanelStore.getState().close(roomKey);
}

export function useSidePanel(roomKey: string): SidePanel | undefined {
  return useSidePanelStore((state) => state.panels[roomKey]);
}
