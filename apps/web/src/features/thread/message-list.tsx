import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowDown, Clock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCurrentUser } from "@/features/auth/session";
import type { ConversationSummary } from "@/lib/api";
import { useMessages } from "@/lib/queries";
import { dayLabel, fullTimestamp, sameDay, timeOfDay } from "@/lib/time";
import { cn } from "@/lib/utils";
import { discardMessage, retryMessage } from "@/realtime/sync";
import { useOutboxStore, useTypists, type OutboxItem } from "@/state/live";

/** Consecutive messages from one sender within this window share a header. */
const GROUP_WINDOW_MS = 5 * 60_000;
/** How close to the bottom counts as "following" the conversation. */
const STICKY_THRESHOLD_PX = 120;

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

export function MessageList({ conversation }: { conversation: ConversationSummary }) {
  const me = useCurrentUser();
  const history = useMessages(conversation.id);
  const outboxItems = useOutboxStore((state) => state.items);
  const typists = useTypists(conversation.id);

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
      .filter((item) => item.conversationId === conversation.id)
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
  }, [history.data, outboxItems, conversation.id]);

  const blocks = useMemo(() => buildBlocks(messages, me.id), [messages, me.id]);
  const firstKey = messages[0]?.key;
  const lastKey = messages[messages.length - 1]?.key;
  const lastIsMine = messages[messages.length - 1]?.senderId === me.id;

  // Track whether the reader is following the bottom of the conversation.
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

  // Start at the bottom when switching conversations.
  useLayoutEffect(() => {
    stickToBottom.current = true;
    setShowJump(false);
    scrollToBottom();
  }, [conversation.id]);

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
      <div className="flex flex-1 flex-col justify-end gap-6 px-4 pb-6 sm:px-8" aria-busy="true">
        <div className="mx-auto w-full max-w-3xl space-y-6">
          <div className="space-y-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-4 w-2/5" />
          </div>
          <div className="ml-auto w-1/2 space-y-2">
            <Skeleton className="ml-auto h-10 w-full rounded-xl" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </div>
      </div>
    );
  }

  if (history.isError) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div>
          <p className="text-muted-foreground">Couldn't load this conversation.</p>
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

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        role="log"
        aria-label={`Messages with ${conversation.participant.displayName}`}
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

          {!hasNextPage && (
            <div className="pt-10 pb-6 text-center">
              <p className="font-serif text-3xl">{conversation.participant.displayName}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {messages.length === 0
                  ? "This is the start of your conversation. Say hello."
                  : `The beginning of your conversation with @${conversation.participant.username}.`}
              </p>
            </div>
          )}

          {blocks.map((block) =>
            block.kind === "day" ? (
              <DaySeparator key={block.key} label={block.label} />
            ) : (
              <MessageGroup
                key={block.key}
                mine={block.mine}
                senderName={block.mine ? "You" : conversation.participant.displayName}
                messages={block.messages}
              />
            )
          )}

          {typists.length > 0 && <TypingIndicator name={conversation.participant.displayName} />}
        </div>
      </div>

      {showJump && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => scrollToBottom(true)}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full shadow-md animate-in fade-in slide-in-from-bottom-1"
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
    <div className="my-5 flex items-center gap-3" role="separator" aria-label={label}>
      <span className="h-px flex-1 bg-border" />
      <span className="text-xs font-medium text-subtle-foreground">{label}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

function MessageGroup({
  mine,
  senderName,
  messages,
}: {
  mine: boolean;
  senderName: string;
  messages: DisplayMessage[];
}) {
  const first = messages[0]!;

  return (
    <div className={cn("mt-4 flex flex-col", mine ? "items-end" : "items-start")}>
      <div className={cn("mb-1 flex items-baseline gap-2 px-1 text-xs", mine && "flex-row-reverse")}>
        {!mine && <span className="font-medium text-foreground">{senderName}</span>}
        <Tooltip>
          <TooltipTrigger asChild>
            <time dateTime={first.createdAt} className="text-subtle-foreground tabular-nums">
              {timeOfDay(first.createdAt)}
            </time>
          </TooltipTrigger>
          <TooltipContent>{fullTimestamp(first.createdAt)}</TooltipContent>
        </Tooltip>
      </div>

      <div className={cn("flex max-w-[min(36rem,85%)] flex-col gap-0.5", mine && "items-end")}>
        {messages.map((message) => (
          <MessageBody key={message.key} message={message} mine={mine} />
        ))}
      </div>
    </div>
  );
}

function MessageBody({ message, mine }: { message: DisplayMessage; mine: boolean }) {
  const failed = message.delivery === "failed";

  return (
    <div className={cn("group/message flex flex-col", mine && "items-end")}>
      <div
        className={cn(
          "text-[15px] leading-relaxed break-words whitespace-pre-wrap",
          mine
            ? "rounded-2xl rounded-br-md bg-own-message px-3.5 py-2"
            : "px-1 py-0.5",
          mine && message.delivery !== "delivered" && !failed && "opacity-70",
          failed && "ring-1 ring-destructive/50"
        )}
      >
        {message.content}
      </div>

      {mine && <DeliveryStatus message={message} />}
    </div>
  );
}

function DeliveryStatus({ message }: { message: DisplayMessage }) {
  if (message.delivery === "delivered") {
    return <span className="sr-only">Delivered</span>;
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
        <button
          className="text-muted-foreground underline-offset-2 hover:underline"
          onClick={() => discardMessage(id)}
        >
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

function TypingIndicator({ name }: { name: string }) {
  return (
    <div className="mt-4 flex items-center gap-2 px-1 text-xs text-muted-foreground" aria-live="polite">
      <span className="flex gap-0.5" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="size-1.5 animate-bounce rounded-full bg-subtle-foreground motion-reduce:animate-none"
            style={{ animationDelay: `${i * 140}ms`, animationDuration: "1s" }}
          />
        ))}
      </span>
      {name} is typing…
    </div>
  );
}
