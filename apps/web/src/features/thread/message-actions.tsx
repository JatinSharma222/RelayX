import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { Copy, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { plainText } from "@/lib/rich-text";
import { roomKey, type Room } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { deleteMessage } from "@/realtime/sync";
import { useComposerStore } from "@/state/composer";

export type ActionableMessage = { id: string; senderId: string; content: string };

type MessageActionsContextValue = {
  room: Room;
  myId: string;
  /** Channel owners/admins may delete anyone's message. */
  canModerate: boolean;
  requestDelete: (message: ActionableMessage) => void;
};

const MessageActionsContext = createContext<MessageActionsContextValue | null>(null);

/** Provides message actions to every bubble and owns the delete confirmation. */
export function MessageActionsProvider({
  room,
  myId,
  canModerate,
  children,
}: {
  room: Room;
  myId: string;
  canModerate: boolean;
  children: ReactNode;
}) {
  const [pendingDelete, setPendingDelete] = useState<ActionableMessage | null>(null);
  const others = pendingDelete && pendingDelete.senderId !== myId;

  return (
    <MessageActionsContext.Provider value={{ room, myId, canModerate, requestDelete: setPendingDelete }}>
      {children}

      <AlertDialog open={pendingDelete !== null} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete message?</AlertDialogTitle>
            <AlertDialogDescription>
              {others
                ? "This removes the message for everyone in the channel. It can't be undone."
                : "This removes the message for everyone. It can't be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingDelete && (
            <p className="line-clamp-3 rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">
              {plainText(pendingDelete.content)}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pendingDelete) deleteMessage(room, pendingDelete.id);
                setPendingDelete(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </MessageActionsContext.Provider>
  );
}

const LONG_PRESS_MS = 450;

/**
 * Wraps a bubble with its actions: a "…" menu that appears on hover/focus,
 * and opens on right-click or long-press too.
 */
export function MessageActions({
  message,
  mine,
  children,
}: {
  message: ActionableMessage;
  mine: boolean;
  children: ReactNode;
}) {
  const context = useContext(MessageActionsContext);
  const startEdit = useComposerStore((state) => state.startEdit);
  const [open, setOpen] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (!context) return children;

  const canEdit = message.senderId === context.myId;
  const canDelete = canEdit || context.canModerate;

  function cancelPress() {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  }

  return (
    <div
      className={cn("group/message flex max-w-full items-center gap-1", mine ? "flex-row-reverse" : "flex-row")}
      onContextMenu={(event) => {
        // Leave the native menu for links and selected text.
        if ((event.target as HTMLElement).closest("a") || window.getSelection()?.toString()) return;
        event.preventDefault();
        setOpen(true);
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== "touch") return;
        pressTimer.current = setTimeout(() => setOpen(true), LONG_PRESS_MS);
      }}
      onPointerUp={cancelPress}
      onPointerMove={cancelPress}
      onPointerCancel={cancelPress}
    >
      {children}

      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          aria-label="Message actions"
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-full text-subtle-foreground opacity-0 outline-none transition-opacity",
            "group-hover/message:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/40",
            "data-[state=open]:bg-muted data-[state=open]:opacity-100"
          )}
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align={mine ? "end" : "start"} className="w-44">
          <DropdownMenuItem onSelect={() => void navigator.clipboard?.writeText(message.content)}>
            <Copy />
            Copy text
          </DropdownMenuItem>
          {canEdit && (
            <DropdownMenuItem
              onSelect={() => startEdit(roomKey(context.room), { messageId: message.id, content: message.content })}
            >
              <Pencil />
              Edit
            </DropdownMenuItem>
          )}
          {canDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => context.requestDelete(message)}>
                <Trash2 />
                Delete…
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
