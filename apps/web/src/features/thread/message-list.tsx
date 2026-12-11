import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowDown, Clock, Pin } from "lucide-react";
import type { MessageReaction, ReplyPreview, ThreadSummary } from "@repo/shared";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import type { MessagePage, WireMessage } from "@/lib/api";
import { isPastHistory, loadLatest, messagesKey, roomKey, useMessages, type Room } from "@/lib/queries";
import { RichText } from "@/lib/rich-text";
import {
  highlightMessage,
  MessageActions,
  MessageActionsProvider,
  messageElementId,
  ReactionBar,
  ReplyQuote,
  threadReplyElementId,
} from "./message-actions";
import { dayLabel, fullTimestamp, relativeDay, sameDay, timeOfDay } from "@/lib/time";
import { groupReplies, withLoadedReplies } from "@/lib/threads";
import { cn } from "@/lib/utils";
import { useDocumentVisible } from "@/lib/use-document-visible";
import { discardMessage, markRoomRead, refreshReadSummarySoon, retryMessage } from "@/realtime/sync";
import { useIslandStore } from "@/state/island";
import { useJumpStore } from "@/state/jump";
import { useSidePanelStore } from "@/state/side-panel";
import { useConnection, useOutboxStore, useTypists, type OutboxItem } from "@/state/live";

/** Consecutive messages from one sender within this window share a header. */
const GROUP_WINDOW_MS = 5 * 60_000;
/** How close to the bottom counts as "following" the conversation. */
const STICKY_THRESHOLD_PX = 120;

export type Sender = { id: string; displayName: string; avatarUrl?: string | null };

export type DisplayMessage = {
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
  /** Replies: the first message of their thread. */
  threadRootId?: string | null;
  /** First messages: the server's count of their replies. */
  thread?: ThreadSummary | null;
};

export function toDisplayMessage(m: WireMessage): DisplayMessage {
  return {
    key: m.id,
    senderId: m.senderId,
    content: m.content,
    createdAt: m.createdAt,
    delivery: "delivered",
    isEdited: m.isEdited,
    reactions: m.reactions,
    replyTo: m.replyTo,
    pinned: m.pinned,
    threadRootId: m.threadRootId,
    thread: m.thread,
  };
}

type Block =
  | { kind: "day"; key: string; label: string }
  | { kind: "unread"; key: string }
  | { kind: "group"; key: string; senderId: string; messages: DisplayMessage[] };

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
        messages: [message],
      };
      blocks.push(group);
    }

    previous = message;
  }

  return blocks;
}

/** Loaded messages of the room (or of one of its threads) plus your unsent ones, oldest first. */
export function useDisplayMessages(
  room: Room,
  data: { pages: MessagePage[] } | undefined,
  threadRootId?: string
): DisplayMessage[] {
  const key = roomKey(room);
  const outboxItems = useOutboxStore((state) => state.items);
  const pendingDeletes = useIslandStore((state) => state.pendingDeletes);

  return useMemo<DisplayMessage[]>(() => {
    const delivered: DisplayMessage[] = (data?.pages ?? [])
      .slice()
      .reverse()
      .flatMap((page) => page.messages)
      .filter((m) => !pendingDeletes[m.id])
      .map(toDisplayMessage);

    const pending: DisplayMessage[] = Object.values(outboxItems)
      .filter((item) => roomKey(item.room) === key && (!threadRootId || item.replyTo?.id === threadRootId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((item) => ({
        key: item.clientTempId,
        senderId: item.senderId,
        content: item.content,
        createdAt: item.createdAt,
        delivery: item.status,
        clientTempId: item.clientTempId,
        replyTo: item.replyTo,
        threadRootId: item.replyTo?.id, // threads are always replied to at their first message
      }));

    return [...delivered, ...pending];
  }, [data, outboxItems, pendingDeletes, key, threadRootId]);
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
  const typists = useTypists(key);

  const scrollRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  /** A row at the top of the view and where it is, to keep it there when the list changes around it. */
  const position = useRef<{ rowId: string; offset: number } | null>(null);
  const [showJump, setShowJump] = useState(false);
  const seenLastKey = useRef<string | undefined>(undefined);

  // Showing a stretch of the past (after jumping to an old message), not the latest messages.
  const past = history.data?.pages[0]?.hasNewer ?? false;
  const wasPast = useRef(past);
  const goToEnd = useRef(false);
  const queryClient = useQueryClient();

  const allMessages = useDisplayMessages(room, history.data);
  const messages = useMemo(
    // What you're sending belongs at the end, which isn't loaded.
    () => (past ? allMessages.filter((m) => m.delivery === "delivered") : allMessages),
    [allMessages, past]
  );
  const loadedReplies = useMemo(() => groupReplies(messages), [messages]);
  // Thread replies live in the thread panel; the channel shows only the root and
  // its "N replies" line. (A reply whose root isn't loaded stays inline, quoted.)
  const visible = useMemo(() => {
    const loaded = new Set(messages.map((m) => m.key));
    return messages.filter((m) => !m.threadRootId || !loaded.has(m.threadRootId));
  }, [messages]);
  const openPanel = useSidePanelStore((state) => state.open);

  // Capture your read position once per visit, before this view moves it.
  const readsLoaded = useIslandStore((state) => state.readsLoaded);
  const [readMarker, setReadMarker] = useState<string | null | undefined>(undefined);
  const unreadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (readMarker !== undefined || !readsLoaded || history.isPending) return;
    setReadMarker(useIslandStore.getState().reads[key]?.lastReadAt ?? null);
  }, [readMarker, readsLoaded, history.isPending, key]);

  const blocks = useMemo(() => buildBlocks(visible, me.id, readMarker), [visible, me.id, readMarker]);

  // DMs: "Delivered" / "Read" under your latest message, while it's the last word.
  const receipt = useMemo(() => {
    if (peerReadAt === undefined || past) return null;
    const last = visible[visible.length - 1];
    if (!last || last.senderId !== me.id || last.delivery !== "delivered") return null;
    const read = peerReadAt !== null && new Date(peerReadAt).getTime() >= new Date(last.createdAt).getTime();
    return { key: last.key, read };
  }, [visible, me.id, peerReadAt, past]);

  // Mark the room read while you're looking at it.
  const pageVisible = useDocumentVisible();
  const connection = useConnection();
  const lastDelivered = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i]!;
      if (message.delivery === "delivered") return message;
    }
    return undefined;
  }, [messages]);

  useEffect(() => {
    if (readMarker === undefined || !pageVisible || !lastDelivered || connection.status !== "open") return;
    markRoomRead(room, { id: lastDelivered.key, createdAt: lastDelivered.createdAt });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readMarker, pageVisible, lastDelivered?.key, connection.status, key]);

  // On arrival, bring the "New messages" line into view if it's above the fold.
  const hasUnreadLine = blocks.some((block) => block.kind === "unread");
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const line = unreadRef.current;
    if (!el || !line || readMarker === undefined || past) return;
    if (line.offsetTop < el.scrollTop) {
      el.scrollTop = Math.max(0, line.offsetTop - 24);
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      stickToBottom.current = distance < STICKY_THRESHOLD_PX;
    }
    // Only when the marker is first captured.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readMarker, hasUnreadLine]);
  const lastKey = visible[visible.length - 1]?.key;
  const lastIsMine = visible[visible.length - 1]?.senderId === me.id;

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottom.current = !past && distance < STICKY_THRESHOLD_PX;
    if (stickToBottom.current) setShowJump(false);
    rememberPosition();
  }

  /** Leaves the past for the latest messages. */
  function returnToLatest() {
    goToEnd.current = true;
    loadLatest(queryClient, room).catch(() => {
      goToEnd.current = false;
      useIslandStore.getState().showFlash({ kind: "notice", text: "Couldn't load the latest messages" });
    });
  }

  // Sending something takes you back to the conversation.
  const sending = allMessages.filter((m) => m.delivery === "queued" || m.delivery === "sending").length;
  const wasSending = useRef(sending);
  useEffect(() => {
    if (past && sending > wasSending.current) returnToLatest();
    wasSending.current = sending;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sending, past]);

  // Coming back to the room later starts at the latest messages again. (Checked
  // a moment later: StrictMode unmounts and remounts once in development.)
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setTimeout(() => {
        if (mounted.current || !isPastHistory(queryClient, room)) return;
        queryClient.removeQueries({ queryKey: messagesKey(room) });
        refreshReadSummarySoon(); // messages that arrived meanwhile weren't counted as unread
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, queryClient]);

  function scrollToBottom(smooth = false) {
    const el = scrollRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reduce ? "smooth" : "auto" });
    stickToBottom.current = true;
    setShowJump(false);
  }

  function rememberPosition() {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    position.current = null;
    for (const row of Array.from(el.querySelectorAll<HTMLElement>(`[id^="${messageElementId("")}"]`))) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom <= top) continue;
      position.current = { rowId: row.id, offset: rect.top - top };
      // Prefer a row that starts in view: one that's cut off may lose its name
      // line when older messages join its group.
      if (rect.top >= top) return;
    }
  }

  function restorePosition() {
    const el = scrollRef.current;
    const row = position.current && document.getElementById(position.current.rowId);
    if (!el || !row) return;
    const moved = row.getBoundingClientRect().top - el.getBoundingClientRect().top - position.current!.offset;
    if (Math.abs(moved) >= 1) el.scrollTop += moved;
  }

  // After every change: follow new messages at the bottom, otherwise keep what
  // you're reading in place — whether older messages, reactions or a spinner
  // appeared above it. (Not left to the browser: Safari doesn't do it, and
  // Chrome loses its place when a whole page arrives.)
  const typing = typists.length > 0;
  const seenTyping = useRef(typing);
  useLayoutEffect(() => {
    if (!scrollRef.current) return;

    const endChanged = lastKey !== seenLastKey.current;
    const typingChanged = typing !== seenTyping.current;
    seenLastKey.current = lastKey;
    seenTyping.current = typing;
    // In the past nothing new arrives at the end, so there's nothing to follow.
    const inPast = past || wasPast.current;
    wasPast.current = past;

    if (goToEnd.current && !past) {
      goToEnd.current = false;
      scrollToBottom();
    } else if (!inPast && ((stickToBottom.current && (endChanged || typingChanged)) || (lastIsMine && endChanged))) {
      scrollToBottom();
    } else {
      restorePosition();
      if (endChanged && !inPast) setShowJump(true);
    }
    rememberPosition();
  });

  // Bring a message someone asked for into view, once it's loaded.
  const jumpTarget = useJumpStore((state) => state.target);
  const jumpHere = jumpTarget?.roomKey === key && !jumpTarget.threadRootId ? jumpTarget.messageId : null;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const row = jumpHere && document.getElementById(messageElementId(jumpHere));
    if (!el || !row) return;
    highlightMessage(row);
    rememberPosition();
    stickToBottom.current = !past && el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD_PX;
    useJumpStore.getState().clear();
  }, [jumpHere, visible, past]);

  // Stay at the bottom when the list itself changes height (on-screen keyboard, growing composer).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (stickToBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [history.isPending]);

  // Load older messages when the top comes into view.
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = history;
  useEffect(() => {
    const sentinel = topSentinelRef.current;
    const root = scrollRef.current;
    if (!sentinel || !root || !hasNextPage) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || isFetchingNextPage) return;
        void fetchNextPage();
      },
      { root, rootMargin: "200px 0px 0px 0px" }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // In the past, load newer messages when the bottom comes into view.
  const bottomSentinelRef = useRef<HTMLDivElement>(null);
  const { hasPreviousPage, isFetchingPreviousPage, fetchPreviousPage } = history;
  useEffect(() => {
    const sentinel = bottomSentinelRef.current;
    const root = scrollRef.current;
    if (!sentinel || !root || !hasPreviousPage) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !isFetchingPreviousPage) void fetchPreviousPage();
      },
      { root, rootMargin: "0px 0px 200px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasPreviousPage, isFetchingPreviousPage, fetchPreviousPage]);

  if (history.isPending) {
    return (
      <div className="flex flex-1 flex-col justify-end space-y-6 px-5 pb-6" aria-busy="true">
        {[60, 40, 50].map((width, i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <div className="space-y-2" style={{ width: `${width}%` }}>
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-4 w-full" />
            </div>
          </div>
        ))}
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
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]"
          role="log"
          aria-label={label}
          aria-live="polite"
          aria-relevant="additions"
        >
          <div className="flex min-h-full w-full flex-col justify-end pt-6 pb-4">
            <div ref={topSentinelRef} aria-hidden="true" />

            {isFetchingNextPage && (
              <div className="flex justify-center py-3">
                <Spinner className="text-subtle-foreground" />
              </div>
            )}

            {!hasNextPage && <div className="px-gutter pt-10 pb-4">{intro(messages.length === 0)}</div>}

            {blocks.map((block) =>
              block.kind === "day" ? (
                <DaySeparator key={block.key} label={block.label} />
              ) : block.kind === "unread" ? (
                <UnreadSeparator key={block.key} ref={unreadRef} />
              ) : (
                <MessageGroup
                  key={block.key}
                  sender={resolveSender(block.senderId)}
                  messages={block.messages}
                  receipt={receipt}
                  rowProps={(message) => {
                    const threadRootId = message.threadRootId ?? message.key;
                    return {
                      threadRootId,
                      thread: withLoadedReplies(message.thread, loadedReplies.get(message.key)),
                      onOpenThread: () => openPanel(key, { kind: "thread", rootId: threadRootId }),
                      resolveSender,
                    };
                  }}
                />
              )
            )}

            {isFetchingPreviousPage && (
              <div className="flex justify-center py-3">
                <Spinner className="text-subtle-foreground" />
              </div>
            )}

            {typingNames.length > 0 && !past && <TypingIndicator label={typingLabel(typingNames)} />}
            <div ref={bottomSentinelRef} aria-hidden="true" />
          </div>
        </div>

        {(showJump || past) && (
          <Button
            size="sm"
            onClick={() => (past ? returnToLatest() : scrollToBottom(true))}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md animate-in fade-in"
          >
            <ArrowDown />
            {past ? "Jump to latest" : "New messages"}
          </Button>
        )}
      </div>
    </MessageActionsProvider>
  );
}

/** A centred date pill on a hairline. */
function DaySeparator({ label }: { label: string }) {
  return (
    <div className="relative my-5 flex items-center justify-center px-gutter" role="separator" aria-label={label}>
      <span className="absolute inset-x-0 top-1/2 h-px bg-hairline" aria-hidden="true" />
      <span className="relative rounded-full bg-glass-strong px-3.5 py-1 text-meta font-medium text-muted-foreground ring-1 ring-hairline backdrop-blur-xl">
        {label}
      </span>
    </div>
  );
}

function UnreadSeparator({ ref }: { ref: React.Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className="my-3 flex items-center gap-3 px-gutter" role="separator" aria-label="New messages">
      <span className="h-px flex-1 bg-foreground/30" />
      <span className="text-[length:max(0.6875rem,10px)] font-semibold tracking-wide text-foreground uppercase">New messages</span>
      <span className="h-px w-6 bg-foreground/30" />
    </div>
  );
}

/** One sender's run of messages: avatar, name and time on the first row only. */
function MessageGroup({
  sender,
  messages,
  receipt,
  rowProps,
}: {
  sender: Sender;
  messages: DisplayMessage[];
  receipt: { key: string; read: boolean } | null;
  rowProps: (message: DisplayMessage) => Partial<MessageRowProps>;
}) {
  return (
    <div className="mt-[calc(var(--rx-msg-gap)-0.5rem)] first:mt-0">
      {messages.map((message, i) => (
        <MessageRow
          key={message.key}
          message={message}
          sender={sender}
          header={i === 0}
          read={receipt?.key === message.key ? receipt.read : undefined}
          {...rowProps(message)}
        />
      ))}
    </div>
  );
}

function Stamp({ iso, className }: { iso: string; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={iso} className={cn("text-meta whitespace-nowrap text-subtle-foreground tabular-nums", className)}>
          {timeOfDay(iso)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{fullTimestamp(iso)}</TooltipContent>
    </Tooltip>
  );
}

type MessageRowProps = {
  message: DisplayMessage;
  sender: Sender;
  /** First of its group: show the avatar, name and time. */
  header: boolean;
  /** DMs only, on your latest message: whether the other person has read it. */
  read?: boolean;
  /** The thread this message starts or belongs to. */
  threadRootId?: string;
  /** Replies to this message (shown as "N replies" under it). */
  thread?: ThreadSummary;
  onOpenThread?: () => void;
  /** Needed for the repliers' avatars. */
  resolveSender?: (userId: string) => Sender;
  /** Give the row its DOM id (off in the thread panel, so ids stay unique). */
  anchor?: boolean;
  /** The row's DOM id inside the thread panel, so replies can be scrolled to. */
  threadAnchor?: boolean;
  /** Don't quote this message (the thread root, inside its own thread). */
  hideQuoteOf?: string;
};

export function MessageRow({
  message,
  sender,
  header,
  read,
  threadRootId,
  thread,
  onOpenThread,
  resolveSender,
  anchor = true,
  threadAnchor = false,
  hideQuoteOf,
}: MessageRowProps) {
  const me = useCurrentUser();
  const mine = message.senderId === me.id;
  const failed = message.delivery === "failed";
  const pending = message.delivery === "queued" || message.delivery === "sending";
  const delivered = message.delivery === "delivered";

  const actionable = {
    id: message.key,
    senderId: message.senderId,
    content: message.content,
    reactions: message.reactions,
    pinned: message.pinned,
    threadRootId,
  };

  const row = (
    <>
      <div className="w-avatar shrink-0">
        {header ? (
          <UserAvatar user={sender} size="row" className="mt-0.5" />
        ) : (
          <Stamp
            iso={message.createdAt}
            className="block pt-[0.25rem] text-right text-[length:max(0.625rem,10px)] opacity-0 transition-opacity group-hover/message:opacity-100"
          />
        )}
      </div>

      <div className="min-w-0 flex-1">
        {header && (
          <div className="flex items-baseline gap-2">
            <span className="truncate text-body font-semibold text-foreground">{sender.displayName}</span>
            <Stamp iso={message.createdAt} />
          </div>
        )}
        {message.pinned && (
          <span className="flex items-center gap-1 text-[length:max(0.6875rem,10px)] font-medium text-subtle-foreground">
            <Pin className="size-3" />
            Pinned
          </span>
        )}
        {message.replyTo && message.replyTo.id !== hideQuoteOf && <ReplyQuote reply={message.replyTo} onOpen={onOpenThread} />}
        <div
          className={cn(
            "text-body break-words whitespace-pre-wrap text-body-foreground",
            pending && "opacity-55",
            failed && "text-destructive"
          )}
        >
          <RichText
            text={message.content}
            myUsername={me.username}
            linkClassName="text-link underline decoration-link/40 underline-offset-2 [overflow-wrap:anywhere] hover:decoration-link"
          />
          {message.isEdited && <span className="ml-1.5 align-baseline text-[length:max(0.6875rem,10px)] text-subtle-foreground">(edited)</span>}
        </div>
        {delivered && <ReactionBar message={actionable} />}
        {thread && onOpenThread && <ThreadLink thread={thread} onOpen={onOpenThread} resolveSender={resolveSender} />}
        {mine && <DeliveryStatus message={message} read={read} />}
      </div>
    </>
  );

  const className = cn(
    "flex gap-3 px-gutter py-1 transition-colors duration-500 hover:bg-row-hover data-[highlight]:bg-row-active"
  );

  return delivered ? (
    <MessageActions message={actionable} id={anchor ? messageElementId(message.key) : threadAnchor ? threadReplyElementId(message.key) : undefined} className={className}>
      {row}
    </MessageActions>
  ) : (
    <div className={className}>{row}</div>
  );
}

/** "[avatars] 4 replies  Last reply 3 days ago" under a thread's first message. */
function ThreadLink({
  thread,
  onOpen,
  resolveSender,
}: {
  thread: ThreadSummary;
  onOpen: () => void;
  resolveSender?: (userId: string) => Sender;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group/thread -ml-1 mt-1.5 flex max-w-full items-center gap-2.5 rounded-row py-1 pr-2.5 pl-1 outline-none ring-1 ring-transparent transition-colors hover:bg-glass-strong hover:ring-hairline focus-visible:ring-2 focus-visible:ring-ring/30"
    >
      {resolveSender && (
        <span className="flex shrink-0 gap-1">
          {thread.senderIds.slice(0, 4).map((id) => (
            <UserAvatar key={id} user={resolveSender(id)} size="tiny" className="rounded-[0.3125rem]" />
          ))}
        </span>
      )}
      <span className="text-[0.75rem] font-medium whitespace-nowrap text-link">
        {thread.count} {thread.count === 1 ? "reply" : "replies"}
      </span>
      <span className="min-w-0 truncate text-meta text-subtle-foreground group-hover/thread:hidden">
        Last reply {relativeDay(thread.lastAt)}
      </span>
      <span className="hidden text-meta text-subtle-foreground group-hover/thread:inline">View thread</span>
    </button>
  );
}

function DeliveryStatus({ message, read }: { message: DisplayMessage; read?: boolean }) {
  if (message.delivery === "delivered") {
    if (read === undefined) return <span className="sr-only">Delivered</span>;
    return (
      <span className="mt-0.5 block text-[length:max(0.6875rem,10px)] font-medium text-subtle-foreground" aria-live="polite">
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
    <div className="mt-3 flex items-center gap-2.5 px-5 text-xs text-muted-foreground" aria-live="polite">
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
