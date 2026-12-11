import { createContext, useContext, useRef, useState, type ComponentType, type ReactNode } from "react";
import { CircleDot, Copy, CornerUpRight, MessagesSquare, MoreHorizontal, Pencil, Pin, PinOff, SmilePlus, Trash2 } from "lucide-react";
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
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ignoreRelease, movedTooFar } from "@/lib/long-press";
import { plainText } from "@/lib/rich-text";
import { roomKey, type Room } from "@/lib/queries";
import { COARSE, matchesMedia } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { deleteMessage, deleteMessageWithUndo, markRoomUnread, setPin, setReaction } from "@/realtime/sync";
import { useComposerStore } from "@/state/composer";
import { closeCoveringPanel, useSidePanelStore } from "@/state/side-panel";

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
 * A message row with its actions: a floating toolbar (react, reply in thread, more) at
 * the row's top-right on hover/focus; the "…" menu also opens on right-click.
 * On touch screens a long press opens the same actions in a bottom sheet.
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
  const openPanel = useSidePanelStore((state) => state.open);
  const [open, setOpen] = useState(false);
  const [reactOpen, setReactOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);

  if (!context) {
    return (
      <div id={id} className={className}>
        {children}
      </div>
    );
  }

  const { room, myId } = context;
  const canEdit = message.senderId === myId;
  const react = (emoji: string) => {
    const mine = message.reactions?.find((r) => r.emoji === emoji)?.userIds.includes(myId) ?? false;
    setReaction(room, message.id, myId, emoji, !mine);
  };
  const canDelete = canEdit || context.canModerate;
  const threadRootId = message.threadRootId;
  const openThread = threadRootId ? () => openPanel(roomKey(room), { kind: "thread", rootId: threadRootId }) : undefined;

  const menuItems = ({ Item, Separator }: MenuKit) => (
    <>
      {openThread && (
        <Item onSelect={openThread}>
          <MessagesSquare />
          Reply in thread
        </Item>
      )}
      <Item onSelect={() => setPin(room, message.id, !message.pinned)}>
        {message.pinned ? <PinOff /> : <Pin />}
        {message.pinned ? "Unpin" : "Pin to room"}
      </Item>
      {!canEdit && (
        <Item onSelect={() => markRoomUnread(room, message.id)}>
          <CircleDot />
          Mark unread from here
        </Item>
      )}
      <Item onSelect={() => void navigator.clipboard?.writeText(message.content)}>
        <Copy />
        Copy text
      </Item>
      {canEdit && (
        <Item
          onSelect={() => {
            closeCoveringPanel(roomKey(room)); // editing happens in the room's composer
            startEdit(roomKey(room), { messageId: message.id, content: message.content });
          }}
        >
          <Pencil />
          Edit
        </Item>
      )}
      {canDelete && (
        <>
          <Separator />
          <Item
            variant="destructive"
            onSelect={() =>
              // Your own: delete now with Undo in the Island. Someone else's: confirm first.
              canEdit ? deleteMessageWithUndo(room, message.id) : context.requestDelete(message)
            }
          >
            <Trash2 />
            {canEdit ? "Delete" : "Delete…"}
          </Item>
        </>
      )}
    </>
  );

  function cancelPress() {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }

  return (
    <>
      <div
        id={id}
        className={cn("group/message relative pointer-coarse:select-none", className)}
        onContextMenu={(event) => {
          // Leave the native menu for links and selected text.
          if ((event.target as HTMLElement).closest("a") || window.getSelection()?.toString()) return;
          event.preventDefault();
          if (matchesMedia(COARSE)) setSheetOpen(true);
          else setOpen(true);
        }}
        onPointerDown={(event) => {
          cancelPress();
          if (event.pointerType !== "touch" || (event.target as HTMLElement).closest("a")) return;
          const timer = setTimeout(() => {
            ignoreRelease();
            setSheetOpen(true);
          }, LONG_PRESS_MS);
          press.current = { timer, x: event.clientX, y: event.clientY };
        }}
        onPointerUp={cancelPress}
        onPointerMove={(event) => {
          if (press.current && movedTooFar(press.current, event)) cancelPress();
        }}
        onPointerCancel={cancelPress}
      >
        {children}

        {/* Floats over the row's top edge; touch screens use the sheet instead. */}
        <div
          className={cn(
            "absolute -top-4 right-4 z-10 flex items-center gap-px rounded-xl bg-popover p-0.5 shadow-[0_4px_16px_rgb(0_0_0/0.12)] ring-1 ring-border backdrop-blur-xl",
            "opacity-0 transition-opacity group-hover/message:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100",
            "pointer-coarse:hidden"
          )}
        >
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
              {menuItems(DROPDOWN_KIT)}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Outside the row, so touches in the sheet don't count as presses on it. */}
      <MessageSheet open={sheetOpen} onOpenChange={setSheetOpen} onReact={react} items={menuItems} />
    </>
  );
}

type MenuKit = {
  Item: ComponentType<{ onSelect: () => void; variant?: "default" | "destructive"; children: ReactNode }>;
  Separator: ComponentType;
};

const DROPDOWN_KIT: MenuKit = {
  Item: ({ onSelect, variant, children }) => (
    <DropdownMenuItem variant={variant} onSelect={onSelect}>
      {children}
    </DropdownMenuItem>
  ),
  Separator: () => <DropdownMenuSeparator />,
};

const SHEET_KIT: MenuKit = {
  Item: ({ onSelect, variant, children }) => (
    <SheetClose
      onClick={onSelect}
      className={cn(
        "flex h-12 w-full items-center gap-3.5 rounded-xl px-3 text-left text-base outline-none active:bg-row-active focus-visible:ring-2 focus-visible:ring-ring/40 [&_svg]:size-5",
        variant === "destructive" ? "text-destructive" : "[&_svg]:text-muted-foreground"
      )}
    >
      {children}
    </SheetClose>
  ),
  Separator: () => <div className="mx-3 my-1 h-px bg-hairline" role="separator" />,
};

type MessageSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReact: (emoji: string) => void;
  items: (kit: MenuKit) => ReactNode;
};

/** Touch screens: a message's reactions and actions. */
function MessageSheet(props: MessageSheetProps) {
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        className="mx-auto max-h-[85dvh] w-full max-w-lg gap-2 overflow-y-auto rounded-t-3xl bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] select-none"
      >
        <SheetTitle className="sr-only">Message actions</SheetTitle>
        <span className="mx-auto h-1 w-9 shrink-0 rounded-full bg-foreground/20" aria-hidden="true" />
        <MessageSheetBody {...props} />
      </SheetContent>
    </Sheet>
  );
}

/** Quick reactions over the actions; "more" swaps both for the full picker. */
function MessageSheetBody({ onOpenChange, onReact, items }: MessageSheetProps) {
  const [picking, setPicking] = useState(false);

  if (picking) {
    return (
      <EmojiPicker
        className="w-full"
        onPick={(emoji) => {
          onReact(emoji);
          onOpenChange(false);
        }}
      />
    );
  }

  return (
    <>
      <div className="flex justify-between gap-1 py-1" role="group" aria-label="Reactions">
        {QUICK_REACTIONS.map((emoji) => (
          <SheetClose
            key={emoji}
            onClick={() => onReact(emoji)}
            aria-label={`React with ${emoji}`}
            className={cn(SHEET_REACTION, "text-2xl")}
          >
            {emoji}
          </SheetClose>
        ))}
        <button type="button" onClick={() => setPicking(true)} aria-label="More reactions" className={SHEET_REACTION}>
          <SmilePlus className="size-5 text-muted-foreground" />
        </button>
      </div>
      <div>{items(SHEET_KIT)}</div>
    </>
  );
}

const SHEET_REACTION =
  "grid size-11 min-w-0 shrink place-items-center rounded-full bg-pill outline-none active:bg-row-active focus-visible:ring-2 focus-visible:ring-ring/40";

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
    <div className="mt-2 flex flex-wrap gap-1.5">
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
                  "flex h-[1.375rem] items-center gap-1 rounded-full px-1.5 touch:h-8 touch:px-2.5 touch:text-[0.8125rem] text-meta tabular-nums outline-none ring-1 backdrop-blur-sm transition-colors",
                  "focus-visible:ring-2 focus-visible:ring-ring/40",
                  reacted
                    ? "bg-row-active font-semibold text-foreground ring-foreground/30"
                    : "bg-pill text-muted-foreground ring-hairline hover:bg-row-active hover:text-foreground"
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
export function ReplyQuote({ reply, onOpen }: { reply: ReplyPreview; /** Opens the thread; omitted inside it. */ onOpen?: () => void }) {
  const context = useContext(MessageActionsContext);
  const name = context ? (reply.senderId === context.myId ? "You" : context.resolveName(reply.senderId)) : "";

  return (
    <button
      type="button"
      onClick={() => {
        if (onOpen) return onOpen();
        const original = document.getElementById(threadReplyElementId(reply.id));
        if (original) highlightMessage(original);
      }}
      aria-label={`Replying to ${name}: show the original message`}
      className="group/quote mb-0.5 flex max-w-[min(36rem,100%)] min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1.5 text-left text-[0.8125rem] leading-snug text-subtle-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <CornerUpRight className="size-3.5 shrink-0 -scale-x-100" />
      <span className="shrink-0 font-semibold text-muted-foreground group-hover/quote:text-foreground">{name}</span>
      <span className="min-w-0 truncate">
        {reply.deleted ? <em>Message deleted</em> : plainText(reply.content)}
      </span>
    </button>
  );
}

/** Scrolls to a message row and briefly highlights it. */
export function highlightMessage(row: HTMLElement): void {
  row.scrollIntoView({ block: "center" });
  row.dataset.highlight = "true";
  setTimeout(() => delete row.dataset.highlight, 1600);
}

/** DOM id of a message row (so replies can scroll to it). */
export function messageElementId(messageId: string): string {
  return `message-${messageId}`;
}

/** The same for a reply in the thread panel, which may be in the room's list too. */
export function threadReplyElementId(messageId: string): string {
  return `thread-reply-${messageId}`;
}

function formatNames(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}
