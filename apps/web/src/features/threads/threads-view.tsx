import { Link } from "react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { MessagesSquare } from "lucide-react";

import { RoomLabel, roomPath } from "@/components/room-label";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import { RoomHeader } from "@/features/thread/room-header";
import { api, type ThreadItem, type ThreadMessage } from "@/lib/api";
import { roomKey, threadsKey } from "@/lib/queries";
import { plainText } from "@/lib/rich-text";
import { fullTimestamp, shortStamp } from "@/lib/time";
import { useInfiniteScroll } from "@/lib/use-infinite-scroll";
import { cn } from "@/lib/utils";
import { useSidePanelStore } from "@/state/side-panel";

/** Threads you started, replied to or were @mentioned in, latest reply first. */
export function ThreadsView() {
  const threads = useInfiniteQuery({
    queryKey: threadsKey,
    queryFn: ({ pageParam }) => api.threads(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const sentinel = useInfiniteScroll(threads);
  const items = threads.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RoomHeader
        leading={
          <span className="grid size-8 place-items-center rounded-lg bg-foreground/[0.05]">
            <MessagesSquare className="size-4 text-muted-foreground" />
          </span>
        }
        title="Threads"
        subtitle="Conversations you're part of"
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-2 px-4 py-5 sm:px-8">
          {threads.isPending &&
            Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-40 w-full rounded-2xl" />)}

          {threads.isError && (
            <div className="py-16 text-center">
              <p className="text-muted-foreground">Couldn't load your threads.</p>
              <Button variant="secondary" className="mt-3" onClick={() => void threads.refetch()}>
                Try again
              </Button>
            </div>
          )}

          {threads.isSuccess && items.length === 0 && (
            <div className="py-20 text-center">
              <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-foreground/[0.05] text-muted-foreground">
                <MessagesSquare className="size-5" />
              </span>
              <p className="mt-4 font-semibold">No threads yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Threads you start, reply to or are mentioned in show up here.
              </p>
            </div>
          )}

          {items.map((item) => (
            <ThreadCard key={item.root.id} item={item} />
          ))}

          <div ref={sentinel} aria-hidden="true" />
          {threads.isFetchingNextPage && (
            <div className="flex justify-center py-3">
              <Spinner className="text-subtle-foreground" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ThreadCard({ item }: { item: ThreadItem }) {
  const openPanel = useSidePanelStore((state) => state.open);
  const { room, root, thread, latestReplies } = item;
  const hidden = thread.count - latestReplies.length;

  return (
    <Link
      to={roomPath(room)}
      onClick={() => openPanel(roomKey(room), { kind: "thread", rootId: root.id })}
      className="block rounded-2xl bg-row-active p-4 shadow-[0_1px_2px_rgb(0_0_0/0.05)] ring-1 ring-border outline-none transition-shadow hover:shadow-[0_4px_16px_rgb(0_0_0/0.07)] focus-visible:ring-2 focus-visible:ring-ring/30"
    >
      <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <RoomLabel room={room} />
        <time
          dateTime={thread.lastAt}
          title={`Last reply ${fullTimestamp(thread.lastAt)}`}
          className="ml-auto shrink-0 tabular-nums"
        >
          {shortStamp(thread.lastAt)}
        </time>
      </div>

      <div className="mt-3">
        <MessageLine message={root} size="md" className="line-clamp-3 text-[0.9375rem]" />
      </div>

      <div className="mt-3 ml-4 space-y-2.5 border-l border-hairline pl-4 sm:ml-5 sm:pl-6">
        {hidden > 0 && (
          <p className="text-xs text-link">
            {hidden} earlier {hidden === 1 ? "reply" : "replies"}
          </p>
        )}
        {latestReplies.map((reply) => (
          <MessageLine key={reply.id} message={reply} size="sm" className="line-clamp-2 text-[0.875rem]" />
        ))}
      </div>
    </Link>
  );
}

function MessageLine({
  message,
  size,
  className,
}: {
  message: ThreadMessage;
  size: "sm" | "md";
  className: string;
}) {
  const me = useCurrentUser();
  return (
    <div className="flex gap-3">
      <UserAvatar user={message.sender} size={size} />
      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] font-semibold">
          {message.sender.id === me.id ? "You" : message.sender.displayName}
        </p>
        <p className={cn("leading-snug break-words", className)}>{plainText(message.content)}</p>
      </div>
    </div>
  );
}
