import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { AtSign, Hash, MessageCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import { RoomHeader } from "@/features/thread/room-header";
import { api, type MentionItem } from "@/lib/api";
import { RichText } from "@/lib/rich-text";
import { fullTimestamp, shortStamp } from "@/lib/time";

/** Every message that @mentions you, newest first, across servers and DMs. */
export function MentionsView() {
  const me = useCurrentUser();
  const sentinel = useRef<HTMLDivElement>(null);

  const mentions = useInfiniteQuery({
    queryKey: ["mentions"],
    queryFn: ({ pageParam }) => api.mentions(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = mentions;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting && !isFetchingNextPage) void fetchNextPage();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const items = mentions.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RoomHeader
        backTo="/"
        leading={
          <span className="grid size-8 place-items-center rounded-lg bg-foreground/[0.05]">
            <AtSign className="size-4 text-muted-foreground" />
          </span>
        }
        title="Mentions"
        subtitle="Messages that @mention you"
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl space-y-2 px-4 py-5 sm:px-8">
          {mentions.isPending &&
            Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}

          {mentions.isError && (
            <div className="py-16 text-center">
              <p className="text-muted-foreground">Couldn't load your mentions.</p>
              <Button variant="secondary" className="mt-3" onClick={() => void mentions.refetch()}>
                Try again
              </Button>
            </div>
          )}

          {mentions.isSuccess && items.length === 0 && (
            <div className="py-20 text-center">
              <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-foreground/[0.05] text-muted-foreground">
                <AtSign className="size-5" />
              </span>
              <p className="mt-4 font-semibold">No mentions yet</p>
              <p className="mt-1 text-sm text-muted-foreground">When someone writes @{me.username}, it shows up here.</p>
            </div>
          )}

          {items.map((item) => (
            <MentionCard key={item.message.id} item={item} myUsername={me.username} />
          ))}

          <div ref={sentinel} aria-hidden="true" />
          {isFetchingNextPage && (
            <div className="flex justify-center py-3">
              <Spinner className="text-subtle-foreground" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MentionCard({ item, myUsername }: { item: MentionItem; myUsername: string }) {
  const path = item.room.type === "CHANNEL" ? `/s/${item.room.serverId}/${item.room.id}` : `/c/${item.room.id}`;

  return (
    <Link
      to={path}
      className="block rounded-2xl bg-row-active p-4 shadow-[0_1px_2px_rgb(0_0_0/0.05)] ring-1 ring-border outline-none transition-shadow hover:shadow-[0_4px_16px_rgb(0_0_0/0.07)] focus-visible:ring-2 focus-visible:ring-ring/30"
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {item.room.type === "CHANNEL" ? (
          <>
            <Hash className="size-3.5" />
            <span className="font-medium text-foreground">{item.room.name}</span>
            <span>· {item.room.serverName}</span>
          </>
        ) : (
          <>
            <MessageCircle className="size-3.5" />
            <span className="font-medium text-foreground">Direct message</span>
          </>
        )}
        <time dateTime={item.message.createdAt} title={fullTimestamp(item.message.createdAt)} className="ml-auto tabular-nums">
          {shortStamp(item.message.createdAt)}
        </time>
      </div>
      <div className="mt-3 flex gap-3">
        <UserAvatar user={item.sender} size="md" />
        <div className="min-w-0 flex-1">
          <p className="text-[0.875rem] font-semibold">{item.sender.displayName}</p>
          <p className="mt-0.5 line-clamp-4 text-[0.9375rem] leading-snug break-words whitespace-pre-wrap">
            <RichText text={item.message.content} myUsername={myUsername} linkClassName="text-link underline" />
          </p>
        </div>
      </div>
    </Link>
  );
}
