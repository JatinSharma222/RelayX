import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertCircle, ArrowDown, Clock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import { roomKey, useMessages, type Room } from "@/lib/queries";
import { dayLabel, fullTimestamp, sameDay, timeOfDay } from "@/lib/time";
import { cn } from "@/lib/utils";
import { discardMessage, retryMessage } from "@/realtime/sync";
import { useOutboxStore, useTypists, type OutboxItem } from "@/state/live";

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
};

type Block =
  | { kind: "day"; key: string; label: string }
  | { kind: "group"; key: string; senderId: string; mine: boolean; messages: DisplayMessage[] };

function buildBlocks(messages: DisplayMessage[], myId: string): Block[] {
  const blocks: Block[] = [];
  let group: Extract<Block, { kind: "group" }> | null = null;
  let previous: DisplayMessage | null = null;

  for (const message of messages) {
    if (!previous || !sameDay(previous.createdAt, message.createdAt)) {
      blocks.push({ kind: "day", key: `day-${message.key}`, label: dayLabel(message.createdAt) });
      group = null;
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
}: {
  room: Room;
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
      .map((m) => ({
        key: m.id,
        senderId: m.senderId,
        content: m.content,
        createdAt: m.createdAt,
        delivery: "delivered" as const,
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
      }));

    return [...delivered, ...pending];
  }, [history.data, outboxItems, key]);

  const blocks = useMemo(() => buildBlocks(messages, me.id), [messages, me.id]);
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
            ) : (
              <MessageGroup
                key={block.key}
                mine={block.mine}
                sender={resolveSender(block.senderId)}
                messages={block.messages}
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
          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-brand text-brand-foreground shadow-lg animate-in fade-in slide-in-from-bottom-1 hover:opacity-90"
        >
          <ArrowDown />
          New messages
        </Button>
      )}
    </div>
  );
}

function DaySeparator({ label }: { label: string }) {
  return (
    <div className="my-6 flex items-center gap-3" role="separator" aria-label={label}>
      <span className="h-px flex-1 bg-border" />
      <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

function MessageGroup({
  mine,
  sender,
  messages,
}: {
  mine: boolean;
  sender: Sender;
  messages: DisplayMessage[];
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
      <div className="mt-4 flex flex-col items-end">
        <div className="mb-1 px-1">{stamp}</div>
        <div className="flex max-w-[min(36rem,85%)] flex-col items-end gap-0.5">
          {messages.map((message, i) => (
            <MessageBubble key={message.key} message={message} mine position={position(i, messages.length)} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mt-4 flex gap-3">
      <UserAvatar user={sender} size="md" className="mt-5" />
      <div className="flex min-w-0 max-w-[min(36rem,85%)] flex-col items-start">
        <div className="mb-1 flex items-baseline gap-2 px-1">
          <span className="text-[13px] font-semibold">{sender.displayName}</span>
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
  single: "rounded-[20px] rounded-br-md",
  first: "rounded-[20px] rounded-br-md",
  middle: "rounded-[20px] rounded-r-md",
  last: "rounded-[20px] rounded-tr-md",
};
const THEIR_CORNERS: Record<Position, string> = {
  single: "rounded-[20px] rounded-tl-md",
  first: "rounded-[20px] rounded-tl-md",
  middle: "rounded-[20px] rounded-l-md",
  last: "rounded-[20px] rounded-bl-md",
};

function MessageBubble({
  message,
  mine,
  position,
}: {
  message: DisplayMessage;
  mine: boolean;
  position: Position;
}) {
  const failed = message.delivery === "failed";
  const pending = message.delivery === "queued" || message.delivery === "sending";

  return (
    <div className={cn("flex flex-col", mine && "items-end")}>
      <div
        className={cn(
          "px-3.5 py-2 text-[15px] leading-[1.45] break-words whitespace-pre-wrap",
          mine
            ? cn(MINE_CORNERS[position], "bg-own-message text-own-message-foreground")
            : cn(THEIR_CORNERS[position], "bg-card text-card-foreground"),
          pending && "opacity-60",
          failed && "ring-1 ring-destructive/60"
        )}
      >
        {message.content}
      </div>

      {mine && <DeliveryStatus message={message} />}
    </div>
  );
}

function DeliveryStatus({ message }: { message: DisplayMessage }) {
  if (message.delivery === "delivered") return <span className="sr-only">Delivered</span>;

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
      <span className="flex items-center gap-1 rounded-full bg-card px-2.5 py-2" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="size-1.5 animate-bounce rounded-full bg-muted-foreground motion-reduce:animate-none"
            style={{ animationDelay: `${i * 140}ms`, animationDuration: "1s" }}
          />
        ))}
      </span>
      {label}
    </div>
  );
}
