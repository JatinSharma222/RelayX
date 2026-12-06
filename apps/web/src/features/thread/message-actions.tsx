import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { CircleDot, Copy, CornerUpRight, MessagesSquare, MoreHorizontal, Pencil, Pin, PinOff, Reply, SmilePlus, Trash2 } from "lucide-react";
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
import { useSidePanelStore } from "@/state/side-panel";

export type ActionableMessage = {
  id: string;
  senderId: string;
  content: string;
  reactions?: MessageReaction[];
  pinned?: boolean;
  /** The thread this message starts or belongs to (enables "Reply in thread"). */
  threadRootId?: string;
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
 * A message row with its actions: a floating toolbar (react, reply, more) at
 * the row's top-right on hover/focus; the "…" menu also opens on right-click
 * or long-press.
 */
export function MessageActions({
  message,
  id,
  className,
  children,
}: {
  message: ActionableMessage;
  /** DOM id of the row (so replies and pins can scroll to it). */
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const context = useContext(MessageActionsContext);
  const startEdit = useComposerStore((state) => state.startEdit);
  const startReply = useComposerStore((state) => state.startReply);
  const openPanel = useSidePanelStore((state) => state.open);
  const [open, setOpen] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (!context) {
    return (
      <div id={id} className={className}>
        {children}
      </div>
    );
  }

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
  const threadRootId = message.threadRootId;
  const openThread = threadRootId ? () => openPanel(roomKey(room), { kind: "thread", rootId: threadRootId }) : undefined;

  function cancelPress() {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  }

  return (
    <div
      id={id}
      className={cn("group/message relative", className)}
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

      {/* Floats over the row's top edge. On touch screens it stays hidden
          (long-press opens the menu, which still anchors here). */}
      <div
        className={cn(
          "absolute -top-4 right-4 z-10 flex items-center gap-px rounded-xl bg-popover p-0.5 shadow-[0_4px_16px_rgb(0_0_0/0.12)] ring-1 ring-border backdrop-blur-xl",
          "opacity-0 transition-opacity group-hover/message:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100",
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

        {openThread && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" aria-label="Reply in thread" onClick={openThread} className={TOOL_BUTTON}>
                <MessagesSquare className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Reply in thread</TooltipContent>
          </Tooltip>
        )}

        <Popover open={reactOpen} onOpenChange={setReactOpen}>
          <PopoverTrigger aria-label="Add reaction" className={TOOL_BUTTON}>
            <SmilePlus className="size-4" />
          </PopoverTrigger>
          <PopoverContent align="end" className="w-auto">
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
          <DropdownMenuContent align="end" className="w-52">
            <QuickReactions onPick={react} />
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={reply}>
              <Reply />
              Reply
            </DropdownMenuItem>
            {openThread && (
              <DropdownMenuItem onSelect={openThread}>
                <MessagesSquare />
                Reply in thread
              </DropdownMenuItem>
            )}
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
      </div>
    </div>
  );
}

const TOOL_BUTTON = cn(
  "grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors",
  "hover:bg-row-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40",
  "data-[state=open]:bg-row-active data-[state=open]:text-foreground"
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

/** Reaction pills under a message; tapping one toggles your reaction. */
export function ReactionBar({ message }: { message: ActionableMessage }) {
  const context = useContext(MessageActionsContext);
  if (!context || !message.reactions?.length) return null;
  const { room, myId, resolveName } = context;

  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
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
                  "flex h-6 items-center gap-1.5 rounded-full px-2 text-[12px] tabular-nums outline-none ring-1 transition-colors",
                  "focus-visible:ring-2 focus-visible:ring-ring/40",
                  reacted
                    ? "bg-row-active font-semibold text-foreground ring-foreground/35"
                    : "bg-pill text-muted-foreground ring-border hover:bg-row-active hover:text-foreground"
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

  return (
    <button
      type="button"
      onClick={() => jumpToMessage(reply.id)}
      aria-label={`Replying to ${name}: show the original message`}
      className="group/quote mb-0.5 flex max-w-xl min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1.5 text-left text-[13px] leading-snug text-subtle-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <CornerUpRight className="size-3.5 shrink-0 -scale-x-100" />
      <span className="shrink-0 font-semibold text-muted-foreground group-hover/quote:text-foreground">{name}</span>
      <span className="min-w-0 truncate">
        {reply.deleted ? <em>Message deleted</em> : plainText(reply.content)}
      </span>
    </button>
  );
}

/** Scrolls the room to a loaded message and briefly highlights it. */
export function jumpToMessage(messageId: string): void {
  const target = document.getElementById(messageElementId(messageId));
  if (!target) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  target.dataset.highlight = "true";
  setTimeout(() => delete target.dataset.highlight, 1600);
}

/** DOM id of a message row (so replies can scroll to it). */
export function messageElementId(messageId: string): string {
  return `message-${messageId}`;
}

function formatNames(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}
