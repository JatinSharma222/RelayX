import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { CircleDot, Copy, MoreHorizontal, Pencil, Pin, PinOff, Reply, SmilePlus, Trash2 } from "lucide-react";
import type { MessageReaction, ReplyPreview } from "@repo/shared";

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
import { EmojiPicker } from "@/components/emoji-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { plainText } from "@/lib/rich-text";
import { roomKey, type Room } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { deleteMessage, deleteMessageWithUndo, markRoomUnread, setPin, setReaction } from "@/realtime/sync";
import { useComposerStore } from "@/state/composer";

export type ActionableMessage = {
  id: string;
  senderId: string;
  content: string;
  reactions?: MessageReaction[];
  pinned?: boolean;
};

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

type MessageActionsContextValue = {
  room: Room;
  myId: string;
  /** Channel owners/admins may delete anyone's message. */
  canModerate: boolean;
  requestDelete: (message: ActionableMessage) => void;
  resolveName: (userId: string) => string;
};

const MessageActionsContext = createContext<MessageActionsContextValue | null>(null);

/** Provides message actions to every bubble and owns the delete confirmation. */
export function MessageActionsProvider({
  room,
  myId,
  canModerate,
  resolveName,
  children,
}: {
  room: Room;
  myId: string;
  canModerate: boolean;
  resolveName: (userId: string) => string;
  children: ReactNode;
}) {
  const [pendingDelete, setPendingDelete] = useState<ActionableMessage | null>(null);
  const others = pendingDelete && pendingDelete.senderId !== myId;

  return (
    <MessageActionsContext.Provider value={{ room, myId, canModerate, requestDelete: setPendingDelete, resolveName }}>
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
  meta,
  children,
}: {
  message: ActionableMessage;
  mine: boolean;
  /** Shown with the tools on hover (e.g. the message's time). */
  meta?: ReactNode;
  children: ReactNode;
}) {
  const context = useContext(MessageActionsContext);
  const startEdit = useComposerStore((state) => state.startEdit);
  const startReply = useComposerStore((state) => state.startReply);
  const [open, setOpen] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (!context) return children;

  const { room, myId } = context;
  const canEdit = message.senderId === myId;
  const reply = () =>
    startReply(roomKey(room), {
      id: message.id,
      senderId: message.senderId,
      content: message.content.slice(0, 200),
      deleted: false,
    });
  const react = (emoji: string) => {
    const mine = message.reactions?.find((r) => r.emoji === emoji)?.userIds.includes(myId) ?? false;
    setReaction(room, message.id, myId, emoji, !mine);
  };
  const canDelete = canEdit || context.canModerate;

  function cancelPress() {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  }

  return (
    <div
      className="group/message relative flex max-w-full"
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

      {/* Overlaid beside the bubble so it never narrows it. On touch screens it stays
          hidden (long-press opens the menu, which still anchors here). */}
      <div
        className={cn(
          "absolute top-1/2 flex -translate-y-1/2 items-center",
          mine ? "right-full flex-row-reverse pr-1" : "left-full pl-1",
          "pointer-coarse:pointer-events-none pointer-coarse:opacity-0"
        )}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-label="Reply" onClick={reply} className={TOOL_BUTTON}>
              <Reply className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Reply</TooltipContent>
        </Tooltip>

        <Popover open={reactOpen} onOpenChange={setReactOpen}>
          <PopoverTrigger aria-label="Add reaction" className={TOOL_BUTTON}>
            <SmilePlus className="size-4" />
          </PopoverTrigger>
          <PopoverContent align={mine ? "end" : "start"} className="w-auto">
            <div className="flex justify-between px-1" role="group" aria-label="Quick reactions">
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    react(emoji);
                    setReactOpen(false);
                  }}
                  aria-label={`React with ${emoji}`}
                  className="grid size-9 place-items-center rounded-full text-xl outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <EmojiPicker
              onPick={(emoji) => {
                react(emoji);
                setReactOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>

        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger aria-label="Message actions" className={TOOL_BUTTON}>
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align={mine ? "end" : "start"} className="w-52">
            <QuickReactions onPick={react} />
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={reply}>
              <Reply />
              Reply
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPin(room, message.id, !message.pinned)}>
              {message.pinned ? <PinOff /> : <Pin />}
              {message.pinned ? "Unpin" : "Pin to room"}
            </DropdownMenuItem>
            {!canEdit && (
              <DropdownMenuItem onSelect={() => markRoomUnread(room, message.id)}>
                <CircleDot />
                Mark unread from here
              </DropdownMenuItem>
            )}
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
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() =>
                    // Your own: delete now with Undo in the Island. Someone else's: confirm first.
                    canEdit ? deleteMessageWithUndo(room, message.id) : context.requestDelete(message)
                  }
                >
                  <Trash2 />
                  {canEdit ? "Delete" : "Delete…"}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

        {meta && (
          <span className="px-1 opacity-0 transition-opacity group-hover/message:opacity-100 group-has-[:focus-visible]/message:opacity-100">
            {meta}
          </span>
        )}
      </div>
    </div>
  );
}

const TOOL_BUTTON = cn(
  "grid size-7 shrink-0 place-items-center rounded-full text-subtle-foreground opacity-0 outline-none transition-opacity",
  "group-hover/message:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/40",
  "data-[state=open]:bg-muted data-[state=open]:opacity-100"
);

function QuickReactions({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <div className="flex items-center gap-0.5" role="group" aria-label="Reactions">
      {QUICK_REACTIONS.map((emoji) => (
        <DropdownMenuItem
          key={emoji}
          onSelect={() => onPick(emoji)}
          aria-label={`React with ${emoji}`}
          className="size-8 justify-center rounded-full p-0 text-lg"
        >
          {emoji}
        </DropdownMenuItem>
      ))}
    </div>
  );
}

/** Reaction pills under a bubble; tapping one toggles your reaction. */
export function ReactionBar({ message, mine }: { message: ActionableMessage; mine: boolean }) {
  const context = useContext(MessageActionsContext);
  if (!context || !message.reactions?.length) return null;
  const { room, myId, resolveName } = context;

  return (
    <div className={cn("mt-1 flex flex-wrap gap-1", mine && "justify-end")}>
      {message.reactions.map(({ emoji, userIds }) => {
        const reacted = userIds.includes(myId);
        const names = userIds.map((id) => (id === myId ? "You" : resolveName(id)));
        return (
          <Tooltip key={emoji}>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setReaction(room, message.id, myId, emoji, !reacted)}
                aria-pressed={reacted}
                aria-label={`${emoji} ${userIds.length}, ${reacted ? "remove your reaction" : "add your reaction"}`}
                className={cn(
                  "flex h-6 items-center gap-1 rounded-full px-2 text-xs tabular-nums outline-none transition-colors",
                  "focus-visible:ring-2 focus-visible:ring-ring/40",
                  reacted
                    ? "bg-foreground/[0.08] font-semibold text-foreground ring-1 ring-foreground/40"
                    : "bg-muted text-muted-foreground hover:bg-foreground/[0.08]"
                )}
              >
                <span className="text-sm leading-none">{emoji}</span>
                {userIds.length}
              </button>
            </TooltipTrigger>
            <TooltipContent>{formatNames(names)} reacted with {emoji}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

/** The quoted message at the top of a reply; clicking it jumps to the original. */
export function ReplyQuote({ reply }: { reply: ReplyPreview }) {
  const context = useContext(MessageActionsContext);
  const name = context ? (reply.senderId === context.myId ? "You" : context.resolveName(reply.senderId)) : "";

  function jump() {
    const target = document.getElementById(messageElementId(reply.id));
    if (!target) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    target.dataset.highlight = "true";
    setTimeout(() => delete target.dataset.highlight, 1600);
  }

  return (
    <button
      type="button"
      onClick={jump}
      className="mb-1 block w-full rounded-md border-l-2 border-current/40 py-0.5 pl-2 text-left text-[13px] leading-snug opacity-75 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-current/40"
    >
      <span className="block font-semibold">{name}</span>
      <span className="line-clamp-2 break-words whitespace-normal">
        {reply.deleted ? <em>Message deleted</em> : plainText(reply.content)}
      </span>
    </button>
  );
}

/** DOM id of a message bubble (so replies can scroll to it). */
export function messageElementId(messageId: string): string {
  return `message-${messageId}`;
}

function formatNames(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}
