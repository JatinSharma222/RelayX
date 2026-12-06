import { memo } from "react";
import { Link } from "react-router";
import { BellOff } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import type { ConversationSummary } from "@/lib/api";
import { roomKey, useConversations } from "@/lib/queries";
import { plainText } from "@/lib/rich-text";
import { shortStamp } from "@/lib/time";
import { cn } from "@/lib/utils";
import { CountBadge, rowClassName, type ListFilter } from "@/features/shell/sidebar";
import { useIslandStore, useMentionCount, useRoomPrefs, useUnread } from "@/state/island";
import { RoomContextMenu, RoomMenuButton } from "@/features/shell/room-menu";
import { useOutboxStore, usePresence, useTypists } from "@/state/live";

export function ConversationList({
  activeId,
  onNewConversation,
  filter = "all",
  compact = false,
}: {
  activeId: string | undefined;
  onNewConversation: () => void;
  filter?: ListFilter;
  /** One-line rows (inside a server); otherwise two-line rows with a preview. */
  compact?: boolean;
}) {
  const conversations = useConversations();
  const unread = useIslandStore((state) => state.unread);
  const prefs = useIslandStore((state) => state.prefs);

  if (conversations.isPending) {
    return (
      <div className="space-y-1 px-1" aria-busy="true" aria-label="Loading conversations">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-2.5 px-2.5 py-1.5">
            <Skeleton className={cn("rounded-avatar", compact ? "size-avatar-sm" : "size-7")} />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3 w-2/5" />
              <Skeleton className="h-3 w-4/5" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (conversations.isError) {
    return (
      <p className="px-3 py-1 text-[0.8125rem] text-muted-foreground">
        Couldn't load messages.{" "}
        <button className="text-link hover:underline" onClick={() => void conversations.refetch()}>
          Try Again
        </button>
      </p>
    );
  }

  if (conversations.data.length === 0) {
    return (
      <p className="px-3 py-1 text-[0.8125rem] text-muted-foreground">
        No messages yet.{" "}
        <button className="text-link hover:underline" onClick={onNewConversation}>
          Start a conversation
        </button>
      </p>
    );
  }

  // Pinned conversations live in the Pinned section instead.
  const visible = conversations.data.filter((c) => {
    const key = roomKey({ type: "CONVERSATION", id: c.id });
    if (prefs[key]?.pinnedAt) return false;
    return filter === "all" || c.id === activeId || (unread[key] ?? 0) > 0;
  });

  if (visible.length === 0) {
    return <p className="px-3 py-1 text-[0.8125rem] text-muted-foreground">You're all caught up.</p>;
  }

  return (
    <ul className="space-y-0.5">
      {visible.map((conversation) => (
        <li key={conversation.id}>
          <ConversationRow conversation={conversation} active={conversation.id === activeId} compact={compact} />
        </li>
      ))}
    </ul>
  );
}

export const ConversationRow = memo(function ConversationRow({
  conversation,
  active,
  compact,
}: {
  conversation: ConversationSummary;
  active: boolean;
  compact: boolean;
}) {
  const me = useCurrentUser();
  const room = { type: "CONVERSATION" as const, id: conversation.id };
  const key = roomKey(room);
  const presence = usePresence(conversation.participant.id);
  const typing = useTypists(key).length > 0;
  const unread = useUnread(key);
  const { muted } = useRoomPrefs(key);
  const mentionCount = useMentionCount(key);
  const hasFailed = useOutboxStore((state) =>
    Object.values(state.items).some((i) => roomKey(i.room) === key && i.status === "failed")
  );

  const last = conversation.lastMessage;
  const fromMe = last?.senderId === me.id;
  const emphasize = unread > 0 && (!muted || mentionCount > 0);
  const name = conversation.participant.displayName;

  const preview = hasFailed ? (
    <span className="text-destructive">Not delivered</span>
  ) : typing ? (
    <span className="italic">typing…</span>
  ) : last ? (
    <>
      {fromMe && "You: "}
      {plainText(last.content)}
    </>
  ) : (
    "No messages yet"
  );

  const status = typing && !active && compact ? (
    <span className="text-xs text-subtle-foreground italic">typing…</span>
  ) : muted && mentionCount === 0 ? (
    <BellOff className="size-3.5 shrink-0 text-subtle-foreground" aria-label="Muted" />
  ) : (
    <CountBadge count={unread} strong={mentionCount > 0} />
  );

  const avatar = (
    <UserAvatar
      user={conversation.participant}
      size={compact ? "tiny" : "sm"}
      presence={presence?.status === "OFFLINE" ? undefined : presence?.status}
      presenceRingClassName="ring-presence-ring"
    />
  );

  return (
    <RoomContextMenu room={room}>
      <div className="group/row relative">
        {compact ? (
          <Link
            to={`/c/${conversation.id}`}
            aria-current={active ? "page" : undefined}
            className={cn(rowClassName(active), "group-hover/row:pr-9", muted && !active && "opacity-60")}
          >
            {avatar}
            <span className={cn("min-w-0 flex-1 truncate", emphasize ? "font-semibold text-foreground" : active ? "font-medium text-foreground" : "text-muted-foreground")}>
              {name}
            </span>
            {status}
          </Link>
        ) : (
          <Link
            to={`/c/${conversation.id}`}
            aria-current={active ? "page" : undefined}
            className={cn(rowClassName(active), "h-auto gap-2.5 py-1.5", muted && !active && "opacity-60")}
          >
            {avatar}
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-2">
                <span className={cn("truncate", emphasize ? "font-semibold text-foreground" : active ? "font-medium text-foreground" : "text-muted-foreground")}>{name}</span>
                {last && (
                  <time
                    dateTime={last.createdAt}
                    className="ml-auto shrink-0 text-meta text-subtle-foreground tabular-nums transition-opacity group-hover/row:opacity-0"
                  >
                    {shortStamp(last.createdAt)}
                  </time>
                )}
              </span>
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-meta leading-snug",
                    emphasize ? "text-muted-foreground" : "text-subtle-foreground"
                  )}
                >
                  {preview}
                </span>
                {status}
              </span>
            </span>
          </Link>
        )}
        <RoomMenuButton room={room} label={name} className={cn("absolute right-1", compact ? "top-1" : "top-1.5")} />
      </div>
    </RoomContextMenu>
  );
});
