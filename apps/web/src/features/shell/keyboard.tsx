import { useEffect } from "react";
import { useNavigate } from "react-router";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { roomKey, useConversations, useServer } from "@/lib/queries";
import { useIslandStore } from "@/state/island";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl";
const ALT = isMac ? "⌥" : "Alt";

/** Whether a key press should be left to the focused text field. */
function typingInField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return true;
  return false;
}

/**
 * Room switching from the keyboard:
 *   Alt+↑ / Alt+↓          previous / next room in the list
 *   Alt+Shift+↑ / ↓        previous / next room with unread messages
 *   ?                      shortcut help
 * In the composer, Alt+arrows only switch rooms while it's empty.
 */
export function useRoomShortcuts({
  serverId,
  activeId,
  onShowHelp,
}: {
  serverId: string | undefined;
  /** The open conversation or channel id. */
  activeId: string | undefined;
  onShowHelp: () => void;
}) {
  const navigate = useNavigate();
  const conversations = useConversations();
  const server = useServer(serverId);

  useEffect(() => {
    const rooms = serverId
      ? (server.data?.channels ?? []).map((c) => ({
          key: roomKey({ type: "CHANNEL", id: c.id }),
          id: c.id,
          path: `/s/${serverId}/${c.id}`,
        }))
      : (conversations.data ?? []).map((c) => ({
          key: roomKey({ type: "CONVERSATION", id: c.id }),
          id: c.id,
          path: `/c/${c.id}`,
        }));

    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;

      if (event.key === "?" && !event.altKey && !typingInField(event.target)) {
        event.preventDefault();
        onShowHelp();
        return;
      }

      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      const target = event.target;
      if (typingInField(target) && (target as HTMLInputElement).value) return;
      if (rooms.length === 0) return;

      const step = event.key === "ArrowDown" ? 1 : -1;
      const current = rooms.findIndex((room) => room.id === activeId);
      const unread = useIslandStore.getState().unread;

      for (let i = 1; i <= rooms.length; i++) {
        const index = current === -1 ? (step === 1 ? i - 1 : rooms.length - i) : current + step * i;
        if (!event.shiftKey && (index < 0 || index >= rooms.length)) return; // don't wrap plain moves
        const room = rooms[(index + rooms.length) % rooms.length]!;
        if (event.shiftKey && !((unread[room.key] ?? 0) > 0)) continue;
        event.preventDefault();
        navigate(room.path);
        return;
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [serverId, activeId, server.data, conversations.data, navigate, onShowHelp]);
}

const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: [MOD, "K"], label: "Search conversations, channels and people" },
  { keys: [ALT, "↑ / ↓"], label: "Previous / next conversation or channel" },
  { keys: [ALT, "Shift", "↑ / ↓"], label: "Previous / next unread" },
  { keys: ["↑"], label: "Edit your last message (empty composer)" },
  { keys: ["Enter"], label: "Send message" },
  { keys: ["Shift", "Enter"], label: "New line" },
  { keys: ["Esc"], label: "Cancel editing or replying" },
  { keys: ["@"], label: "Mention someone" },
  { keys: ["?"], label: "Show this list" },
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Get around RelayX without the mouse.</DialogDescription>
        </DialogHeader>
        <dl className="divide-y divide-border text-sm">
          {SHORTCUTS.map(({ keys, label }) => (
            <div key={label} className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="shrink-0">
                <KbdGroup>
                  {keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </KbdGroup>
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
