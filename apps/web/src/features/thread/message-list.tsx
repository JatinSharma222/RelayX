import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertCircle, ArrowDown, Clock, Pin } from "lucide-react";
import type { MessageReaction, ReplyPreview } from "@repo/shared";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import { roomKey, useMessages, type Room } from "@/lib/queries";
import { RichText } from "@/lib/rich-text";
import { MessageActions, MessageActionsProvider, ReactionBar, ReplyQuote, messageElementId } from "./message-actions";
import { dayLabel, fullTimestamp, sameDay, timeOfDay } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useDocumentVisible } from "@/lib/use-document-visible";
import { discardMessage, markRoomRead, retryMessage } from "@/realtime/sync";
import { useIslandStore } from "@/state/island";
import { useConnection, useOutboxStore, useTypists, type OutboxItem } from "@/state/live";

/** Consecutive messages from one sender within this window share a header. */
const GROUP_WINDOW_MS = 5 * 60_000;
/** How close to the bottom counts as "following" the conversation. */
const STICKY_THRESHOLD_PX = 120;

export type Sender = { id: string; displayName: string; avatarUrl?: string | null };

type DisplayMessage = {
  key: string;
  senderId: string;
  content: string;
  createdAt: string;
  delivery: "delivered" | OutboxItem["status"];
  clientTempId?: string;
  isEdited?: boolean;
  reactions?: MessageReaction[];
  replyTo?: ReplyPreview | null;
  pinned?: boolean;
};

type Block =
  | { kind: "day"; key: string; label: string }
  | { kind: "unread"; key: string }
  | { kind: "group"; key: string; senderId: string; mine: boolean; messages: DisplayMessage[] };

/**
 * @param readMarker  Your read position when the room was opened: a "New
 *   messages" line goes before the first later message from someone else.
 */
function buildBlocks(messages: DisplayMessage[], myId: string, readMarker: string | null | undefined): Block[] {
  const blocks: Block[] = [];
  let group: Extract<Block, { kind: "group" }> | null = null;
  let previous: DisplayMessage | null = null;
  let unreadPlaced = readMarker === undefined;
  const markerTime = readMarker ? new Date(readMarker).getTime() : -Infinity;

  for (const message of messages) {
    if (!previous || !sameDay(previous.createdAt, message.createdAt)) {
      blocks.push({ kind: "day", key: `day-${message.key}`, label: dayLabel(message.createdAt) });
      group = null;
    }

    if (
      !unreadPlaced &&
      message.delivery === "delivered" &&
      message.senderId !== myId &&
      new Date(message.createdAt).getTime() > markerTime
    ) {
      blocks.push({ kind: "unread", key: `unread-${message.key}` });
      group = null;
      unreadPlaced = true;
    }

    const continues =
      group &&
      previous &&
      previous.senderId === message.senderId &&
      new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() < GROUP_WINDOW_MS;

    if (continues && group) {
      group.messages.push(message);
    } else {
      group = {
        kind: "group",
        key: `group-${message.key}`,
        senderId: message.senderId,
        mine: message.senderId === myId,
        messages: [message],
      };
      blocks.push(group);
    }

    previous = message;
  }

  return blocks;
}

export function MessageList({
  room,
  label,
  intro,
  resolveSender,
  typingLabel,
  canModerate = false,
  peerReadAt,
}: {
  room: Room;
  /** DMs: how far the other person has read (enables "Read" receipts). */
  peerReadAt?: string | null;
  /** Whether you may delete other people's messages here. */
  canModerate?: boolean;
  /** Accessible name of the message log. */
  label: string;
  /** Shown at the very beginning of the history. */
  intro: (isEmpty: boolean) => ReactNode;
  resolveSender: (userId: string) => Sender;
  /** e.g. "Maya is typing…" for the given usernames. */
  typingLabel: (names: string[]) => string;
}) {
  const me = useCurrentUser();
  const history = useMessages(room);
  const key = roomKey(room);
  const outboxItems = useOutboxStore((state) => state.items);
  const pendingDeletes = useIslandStore((state) => state.pendingDeletes);
  const typists = useTypists(key);

  const scrollRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const prependAnchor = useRef<{ height: number; top: number } | null>(null);
  const [showJump, setShowJump] = useState(false);
  const seenLastKey = useRef<string | undefined>(undefined);

  const messages = useMemo<DisplayMessage[]>(() => {
    const delivered: DisplayMessage[] = (history.data?.pages ?? [])
      .slice()
      .reverse()
      .flatMap((page) => page.messages)
      .filter((m) => !pendingDeletes[m.id])
      .map((m) => ({
        key: m.id,
        senderId: m.senderId,
        content: m.content,
        createdAt: m.createdAt,
        delivery: "delivered" as const,
        isEdited: m.isEdited,
        reactions: m.reactions,
        replyTo: m.replyTo,
        pinned: m.pinned,
      }));

    const pending: DisplayMessage[] = Object.values(outboxItems)
      .filter((item) => roomKey(item.room) === key)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((item) => ({
        key: item.clientTempId,
        senderId: item.senderId,
        content: item.content,
        createdAt: item.createdAt,
        delivery: item.status,
        clientTempId: item.clientTempId,
        replyTo: item.replyTo,
      }));

    return [...delivered, ...pending];
  }, [history.data, outboxItems, pendingDeletes, key]);

  // Capture your read position once per visit, before this view moves it.
  const readsLoaded = useIslandStore((state) => state.readsLoaded);
  const [readMarker, setReadMarker] = useState<string | null | undefined>(undefined);
  const unreadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (readMarker !== undefined || !readsLoaded || history.isPending) return;
    setReadMarker(useIslandStore.getState().reads[key]?.lastReadAt ?? null);
  }, [readMarker, readsLoaded, history.isPending, key]);

  const blocks = useMemo(() => buildBlocks(messages, me.id, readMarker), [messages, me.id, readMarker]);

  // DMs: "Delivered" / "Read" under your latest message, while it's the last word.
  const receipt = useMemo(() => {
    if (peerReadAt === undefined) return null;
    const last = messages[messages.length - 1];
    if (!last || last.senderId !== me.id || last.delivery !== "delivered") return null;
    const read = peerReadAt !== null && new Date(peerReadAt).getTime() >= new Date(last.createdAt).getTime();
    return { key: last.key, read };
  }, [messages, me.id, peerReadAt]);

  // Mark the room read while you're looking at it.
  const visible = useDocumentVisible();
  const connection = useConnection();
  const lastDelivered = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i]!;
      if (message.delivery === "delivered") return message;
    }
    return undefined;
  }, [messages]);

  useEffect(() => {
    if (readMarker === undefined || !visible || !lastDelivered || connection.status !== "open") return;
    markRoomRead(room, { id: lastDelivered.key, createdAt: lastDelivered.createdAt });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readMarker, visible, lastDelivered?.key, connection.status, key]);

  // On arrival, bring the "New messages" line into view if it's above the fold.
  const hasUnreadLine = blocks.some((block) => block.kind === "unread");
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const line = unreadRef.current;
    if (!el || !line || readMarker === undefined) return;
    if (line.offsetTop < el.scrollTop) {
      el.scrollTop = Math.max(0, line.offsetTop - 24);
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      stickToBottom.current = distance < STICKY_THRESHOLD_PX;
    }
    // Only when the marker is first captured.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readMarker, hasUnreadLine]);
  const firstKey = messages[0]?.key;
  const lastKey = messages[messages.length - 1]?.key;
  const lastIsMine = messages[messages.length - 1]?.senderId === me.id;

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottom.current = distance < STICKY_THRESHOLD_PX;
    if (stickToBottom.current) setShowJump(false);
  }

  function scrollToBottom(smooth = false) {
    const el = scrollRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reduce ? "smooth" : "auto" });
    stickToBottom.current = true;
    setShowJump(false);
  }

  // Keep position stable when older messages are prepended; follow new ones at the bottom.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    if (prependAnchor.current) {
      const { height, top } = prependAnchor.current;
      el.scrollTop = el.scrollHeight - height + top;
      prependAnchor.current = null;
      return;
    }

    if (stickToBottom.current || lastIsMine) scrollToBottom();
    else if (lastKey !== seenLastKey.current) setShowJump(true);
    seenLastKey.current = lastKey;
    // React to older pages arriving (firstKey), new messages (lastKey) or typing appearing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstKey, lastKey, typists.length > 0]);

  // Load older messages when the top comes into view.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = history;
  useEffect(() => {
    const sentinel = topSentinelRef.current;
    const root = scrollRef.current;
    if (!sentinel || !root || !hasNextPage) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || isFetchingNextPage) return;
        prependAnchor.current = { height: root.scrollHeight, top: root.scrollTop };
        void fetchNextPage();
      },
      { root, rootMargin: "200px 0px 0px 0px" }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (history.isPending) {
    return (
      <div className="flex flex-1 flex-col justify-end px-4 pb-6 sm:px-8" aria-busy="true">
        <div className="mx-auto w-full max-w-3xl space-y-6">
          {[60, 40, 50].map((width, i) => (
            <div key={i} className={cn("flex gap-3", i === 1 && "justify-end")}>
              {i !== 1 && <Skeleton className="size-9 shrink-0 rounded-full" />}
              <div className="space-y-2" style={{ width: `${width}%` }}>
                {i !== 1 && <Skeleton className="h-3 w-24" />}
                <Skeleton className="h-10 w-full rounded-2xl" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (history.isError) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div>
          <p className="text-muted-foreground">Couldn't load these messages.</p>
          <Button
            variant="secondary"
            className="mt-3"
            onClick={() => void history.refetch()}
            disabled={history.isFetching}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const typingNames = typists.filter(Boolean);

  return (
    <MessageActionsProvider
      room={room}
      myId={me.id}
      canModerate={canModerate}
      resolveName={(userId) => resolveSender(userId).displayName}
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          role="log"
          aria-label={label}
          aria-live="polite"
          aria-relevant="additions"
        >
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-end px-4 pt-6 pb-4 sm:px-8">
            <div ref={topSentinelRef} aria-hidden="true" />

            {isFetchingNextPage && (
              <div className="flex justify-center py-3">
                <Spinner className="text-subtle-foreground" />
              </div>
            )}

            {!hasNextPage && <div className="pt-10 pb-4">{intro(messages.length === 0)}</div>}

            {blocks.map((block) =>
              block.kind === "day" ? (
                <DaySeparator key={block.key} label={block.label} />
              ) : block.kind === "unread" ? (
                <UnreadSeparator key={block.key} ref={unreadRef} />
              ) : (
                <MessageGroup
                  key={block.key}
                  mine={block.mine}
                  sender={resolveSender(block.senderId)}
                  messages={block.messages}
                  receipt={receipt}
                />
              )
            )}

            {typingNames.length > 0 && <TypingIndicator label={typingLabel(typingNames)} />}
          </div>
        </div>

        {showJump && (
          <Button
            size="sm"
            onClick={() => scrollToBottom(true)}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md animate-in fade-in"
          >
            <ArrowDown />
            New messages
          </Button>
        )}
      </div>
    </MessageActionsProvider>
  );
}

function DaySeparator({ label }: { label: string }) {
  return (
    <div className="my-5 text-center text-[11px] font-medium text-subtle-foreground" role="separator" aria-label={label}>
      {label}
    </div>
  );
}

function UnreadSeparator({ ref }: { ref: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className="my-4 flex items-center gap-3" role="separator" aria-label="New messages">
      <span className="h-px flex-1 bg-foreground/25" />
      <span className="text-[11px] font-semibold tracking-wide text-foreground uppercase">New messages</span>
      <span className="h-px flex-1 bg-foreground/25" />
    </div>
  );
}

function MessageGroup({
  mine,
  sender,
  messages,
  receipt,
}: {
  mine: boolean;
  sender: Sender;
  messages: DisplayMessage[];
  receipt: { key: string; read: boolean } | null;
}) {
  const first = messages[0]!;

  const stamp = (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={first.createdAt} className="text-[11px] text-subtle-foreground tabular-nums">
          {timeOfDay(first.createdAt)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{fullTimestamp(first.createdAt)}</TooltipContent>
    </Tooltip>
  );

  if (mine) {
    return (
      <div className="mt-3 flex flex-col items-end">
        <div className="mb-0.5 px-3">{stamp}</div>
        <div className="flex max-w-[min(36rem,80%)] flex-col items-end gap-0.5">
          {messages.map((message, i) => (
            <MessageBubble
              key={message.key}
              message={message}
              mine
              position={position(i, messages.length)}
              read={receipt?.key === message.key ? receipt.read : undefined}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3 flex items-end gap-2">
      <UserAvatar user={sender} size="sm" className="mb-0.5" />
      <div className="flex min-w-0 max-w-[min(36rem,80%)] flex-col items-start">
        <div className="mb-0.5 flex items-baseline gap-1.5 px-3">
          <span className="text-[11px] text-subtle-foreground">{sender.displayName}</span>
          <span className="text-[11px] text-subtle-foreground" aria-hidden="true">·</span>
          {stamp}
        </div>
        <div className="flex flex-col items-start gap-0.5">
          {messages.map((message, i) => (
            <MessageBubble key={message.key} message={message} mine={false} position={position(i, messages.length)} />
          ))}
        </div>
      </div>
    </div>
  );
}

type Position = "single" | "first" | "middle" | "last";

function position(index: number, count: number): Position {
  if (count === 1) return "single";
  if (index === 0) return "first";
  if (index === count - 1) return "last";
  return "middle";
}

// Tighter corners where bubbles in a group meet.
const MINE_CORNERS: Record<Position, string> = {
  single: "rounded-[18px]",
  first: "rounded-[18px] rounded-br-[6px]",
  middle: "rounded-[18px] rounded-r-[6px]",
  last: "rounded-[18px] rounded-tr-[6px]",
};
const THEIR_CORNERS: Record<Position, string> = {
  single: "rounded-[18px]",
  first: "rounded-[18px] rounded-bl-[6px]",
  middle: "rounded-[18px] rounded-l-[6px]",
  last: "rounded-[18px] rounded-tl-[6px]",
};

function MessageBubble({
  message,
  mine,
  position,
  read,
}: {
  message: DisplayMessage;
  mine: boolean;
  position: Position;
  /** DMs only, on your latest message: whether the other person has read it. */
  read?: boolean;
}) {
  const me = useCurrentUser();
  const failed = message.delivery === "failed";
  const pending = message.delivery === "queued" || message.delivery === "sending";

  const actionable = {
    id: message.key,
    senderId: message.senderId,
    content: message.content,
    reactions: message.reactions,
    pinned: message.pinned,
  };

  const bubble = (
    <div
      id={message.delivery === "delivered" ? messageElementId(message.key) : undefined}
      className={cn(
        "transition-shadow duration-500 data-[highlight]:ring-3 data-[highlight]:ring-foreground/30",
        "min-w-0 px-3 py-[7px] text-[15px] leading-[1.35] break-words whitespace-pre-wrap",
        mine
          ? cn(MINE_CORNERS[position], "bg-own-message text-own-message-foreground")
          : cn(THEIR_CORNERS[position], "bg-their-message text-foreground"),
        pending && "opacity-60",
        failed && "ring-1 ring-destructive/60"
      )}
    >
      {message.replyTo && <ReplyQuote reply={message.replyTo} />}
      <RichText
        text={message.content}
        myUsername={me.username}
        linkClassName={cn(
          "underline underline-offset-2 [overflow-wrap:anywhere]",
          mine ? "decoration-current/50 hover:decoration-current" : "text-link decoration-link/40 hover:decoration-link"
        )}
      />
      {message.isEdited && <span className="ml-1.5 align-baseline text-[11px] opacity-55">(edited)</span>}
    </div>
  );

  return (
    <div className={cn("flex max-w-full flex-col", mine && "items-end")}>
      {message.pinned && (
        <span className="mb-0.5 flex items-center gap-1 px-2 text-[11px] font-medium text-subtle-foreground">
          <Pin className="size-3" />
          Pinned
        </span>
      )}
      {message.delivery === "delivered" ? (
        <>
          <MessageActions
            message={actionable}
            mine={mine}
            meta={
              <Tooltip>
                <TooltipTrigger asChild>
                  <time dateTime={message.createdAt} className="text-[11px] whitespace-nowrap text-subtle-foreground tabular-nums">
                    {timeOfDay(message.createdAt)}
                  </time>
                </TooltipTrigger>
                <TooltipContent>{fullTimestamp(message.createdAt)}</TooltipContent>
              </Tooltip>
            }
          >
            {bubble}
          </MessageActions>
          <ReactionBar message={actionable} mine={mine} />
        </>
      ) : (
        bubble
      )}

      {mine && <DeliveryStatus message={message} read={read} />}
    </div>
  );
}

function DeliveryStatus({ message, read }: { message: DisplayMessage; read?: boolean }) {
  if (message.delivery === "delivered") {
    if (read === undefined) return <span className="sr-only">Delivered</span>;
    return (
      <span className="mt-1 px-1 text-[11px] font-medium text-subtle-foreground" aria-live="polite">
        {read ? "Read" : "Delivered"}
      </span>
    );
  }

  if (message.delivery === "failed" && message.clientTempId) {
    const id = message.clientTempId;
    return (
      <span className="mt-1 flex items-center gap-1 text-xs text-destructive" role="status">
        <AlertCircle className="size-3.5" />
        Not sent
        <span aria-hidden="true">·</span>
        <button className="font-medium underline-offset-2 hover:underline" onClick={() => retryMessage(id)}>
          Retry
        </button>
        <span aria-hidden="true">·</span>
        <button className="text-muted-foreground underline-offset-2 hover:underline" onClick={() => discardMessage(id)}>
          Discard
        </button>
      </span>
    );
  }

  return (
    <span className="mt-1 flex items-center gap-1 text-xs text-subtle-foreground" role="status">
      <Clock className="size-3" />
      {message.delivery === "queued" ? "Waiting for connection" : "Sending"}
    </span>
  );
}

function TypingIndicator({ label }: { label: string }) {
  return (
    <div className="mt-4 flex items-center gap-2.5 pl-1 text-xs text-muted-foreground" aria-live="polite">
      <span className="flex items-center gap-1 rounded-full bg-their-message px-3 py-2.5" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="size-1.5 animate-pulse rounded-full bg-muted-foreground motion-reduce:animate-none"
            style={{ animationDelay: `${i * 200}ms`, animationDuration: "1.2s" }}
          />
        ))}
      </span>
      {label}
    </div>
  );
}
