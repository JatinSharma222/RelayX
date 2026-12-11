import { useLayoutEffect, useRef, type ReactNode } from "react";
import { SquareArrowOutUpRight, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCurrentUser } from "@/features/auth/session";
import { ApiError } from "@/lib/api";
import { roomKey, useThread, type Room } from "@/lib/queries";
import { withLoadedReplies } from "@/lib/threads";
import { cn } from "@/lib/utils";
import { useJumpStore } from "@/state/jump";
import { useSidePanelStore } from "@/state/side-panel";

import { Composer } from "./composer";
import type { MentionCandidate } from "./mention-picker";
import { highlightMessage, MessageActionsProvider, threadReplyElementId } from "./message-actions";
import { MessageRow, toDisplayMessage, useDisplayMessages, type Sender } from "./message-list";
import { useShowInRoom } from "./use-open-message";

/**
 * The room's right-hand panel (thread, pins, members, details). Beside the
 * messages when the room area is wide enough for both, otherwise over them;
 * on phones it's a full screen.
 */
export function SidePanelFrame({
  room,
  title,
  subtitle,
  actions,
  children,
}: {
  room: Room;
  title: string;
  subtitle?: ReactNode;
  /** Extra header buttons, before Close. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const close = useSidePanelStore((state) => state.close);

  return (
    <aside
      aria-label={title}
      data-side-panel=""
      className={cn(
        "flex w-full shrink-0 flex-col border-hairline max-md:pt-safe-top md:w-panel md:border-l",
        "@max-[53rem]/room:absolute @max-[53rem]/room:inset-y-0 @max-[53rem]/room:right-0 @max-[53rem]/room:z-20 @max-[53rem]/room:bg-background @max-[53rem]/room:shadow-[-16px_0_48px_rgb(0_0_0/0.18)]",
        "animate-in fade-in slide-in-from-right-4 duration-200 motion-reduce:animate-none"
      )}
    >
      <header className="flex h-pane-header shrink-0 items-center gap-2.5 border-b border-hairline pr-3 pl-gutter">
        <h2 className="shrink-0 text-body font-semibold">{title}</h2>
        {subtitle && <span className="min-w-0 truncate text-[0.75rem] text-subtle-foreground">{subtitle}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {actions}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => close(roomKey(room))}
                aria-label={`Close ${title.toLowerCase()}`}
                className="grid size-control place-items-center rounded-full bg-pill text-muted-foreground outline-none transition-colors hover:bg-row-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
              >
                <X className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Close</TooltipContent>
          </Tooltip>
        </span>
      </header>
      {children}
    </aside>
  );
}

/** A message and every reply under it, with a composer that replies into the thread. */
export function ThreadPanel({
  room,
  rootId,
  roomLabel,
  resolveSender,
  mentionCandidates,
  canModerate = false,
}: {
  room: Room;
  rootId: string;
  /** e.g. "#general" or the other person's name. */
  roomLabel: string;
  resolveSender: (userId: string) => Sender;
  mentionCandidates?: MentionCandidate[];
  canModerate?: boolean;
}) {
  const me = useCurrentUser();
  const showInRoom = useShowInRoom();
  const thread = useThread(room, rootId);
  const replies = useDisplayMessages(room, thread.data, rootId);
  // The same on every page; null if it was deleted while its replies remain.
  const rootMessage = thread.data?.pages[0]?.root;
  const root = rootMessage ? toDisplayMessage(rootMessage) : null;
  const count = withLoadedReplies(root?.thread, replies)?.count ?? 0;

  const scrollRef = useRef<HTMLDivElement>(null);
  const beforeOlder = useRef<{ height: number; top: number } | null>(null);
  const firstKey = replies[0]?.key;
  const lastKey = replies[replies.length - 1]?.key;

  // Follow the conversation, but stay put when earlier replies are added above.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const before = beforeOlder.current;
    beforeOlder.current = null;
    el.scrollTop = before ? el.scrollHeight - before.height + before.top : el.scrollHeight;
  }, [firstKey, lastKey, thread.isPending]);

  // Bring a reply someone asked for into view, loading earlier replies until it's there.
  const jumpTarget = useJumpStore((state) => state.target);
  const jumpHere =
    jumpTarget?.roomKey === roomKey(room) && jumpTarget.threadRootId === rootId ? jumpTarget.messageId : null;
  const { hasNextPage, isFetching, fetchNextPage } = thread;
  useLayoutEffect(() => {
    if (!jumpHere || isFetching) return;
    const row = document.getElementById(threadReplyElementId(jumpHere));
    if (!row && hasNextPage) {
      void fetchNextPage();
      return;
    }
    if (row) highlightMessage(row);
    useJumpStore.getState().clear();
  }, [jumpHere, replies, isFetching, hasNextPage, fetchNextPage]);

  function showEarlier() {
    const el = scrollRef.current;
    if (el) beforeOlder.current = { height: el.scrollHeight, top: el.scrollTop };
    void fetchNextPage();
  }

  if (thread.isPending || (!root && replies.length === 0)) {
    return (
      <SidePanelFrame room={room} title="Thread" subtitle={roomLabel}>
        <div className="p-6 text-center text-sm text-muted-foreground">
          {thread.isPending ? (
            <Spinner className="mx-auto" />
          ) : thread.isError && !(thread.error instanceof ApiError && thread.error.status === 404) ? (
            <>
              <p>Couldn't load this thread.</p>
              <Button variant="secondary" size="sm" className="mt-3" onClick={() => void thread.refetch()}>
                Try again
              </Button>
            </>
          ) : (
            "This message isn't available any more."
          )}
        </div>
      </SidePanelFrame>
    );
  }

  return (
    <SidePanelFrame
      room={room}
      title="Thread"
      subtitle={roomLabel}
      actions={
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => void showInRoom(room, { id: rootId })}
              aria-label="Show in channel"
              className="grid size-control place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 [&_svg]:size-icon"
            >
              <SquareArrowOutUpRight />
            </button>
          </TooltipTrigger>
          <TooltipContent>Show in channel</TooltipContent>
        </Tooltip>
      }
    >
      <MessageActionsProvider
        room={room}
        myId={me.id}
        canModerate={canModerate}
        resolveName={(userId) => resolveSender(userId).displayName}
      >
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-4 pb-4" role="log" aria-label="Thread">
          {root ? (
            <MessageRow message={root} sender={resolveSender(root.senderId)} header anchor={false} />
          ) : (
            <p className="px-gutter text-body text-muted-foreground italic">The first message was deleted.</p>
          )}

          <div className="mt-4 mb-1 flex items-center gap-3 px-gutter" role="separator">
            <span className="shrink-0 text-meta text-subtle-foreground">
              {count === 0 ? "No replies yet" : `${count} ${count === 1 ? "reply" : "replies"}`}
            </span>
            <span className="h-px flex-1 bg-hairline" />
          </div>

          {hasNextPage && (
            <div className="flex justify-center py-2">
              <Button variant="ghost" size="sm" onClick={showEarlier} disabled={thread.isFetchingNextPage}>
                {thread.isFetchingNextPage && <Spinner />}
                Show earlier replies
              </Button>
            </div>
          )}

          {/* Every reply gets its own name line, a little tighter than the room. */}
          {replies.map((message) => (
            <div key={message.key} className="mt-[calc(var(--rx-reply-gap)-0.5rem)]">
              <MessageRow message={message} sender={resolveSender(message.senderId)} header anchor={false} threadAnchor hideQuoteOf={rootId} />
            </div>
          ))}
        </div>

        {root && (
          <Composer
            room={room}
            thread={{ id: root.key, senderId: root.senderId, content: root.content.slice(0, 200), deleted: false }}
            placeholder="Reply"
            mentionCandidates={mentionCandidates}
            className="px-4"
          />
        )}
      </MessageActionsProvider>
    </SidePanelFrame>
  );
}
