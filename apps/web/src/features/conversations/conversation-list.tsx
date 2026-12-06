import { memo } from "react";
import { Link } from "react-router";

import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import type { ConversationSummary } from "@/lib/api";
import { roomKey, useConversations } from "@/lib/queries";
import { plainText } from "@/lib/rich-text";
import { shortStamp } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useUnread } from "@/state/island";
import { useOutboxStore, usePresence, useTypists } from "@/state/live";

export function ConversationList({
  activeId,
  onNewConversation,
}: {
  activeId: string | undefined;
  onNewConversation: () => void;
}) {
  const conversations = useConversations();

  if (conversations.isPending) {
    return (
      <div className="space-y-1 px-1" aria-busy="true" aria-label="Loading conversations">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-2.5 py-2 pr-2 pl-4">
            <Skeleton className="size-10 rounded-full" />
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
      <p className="px-2 py-1 text-[13px] text-muted-foreground">
        Couldn't load messages.{" "}
        <button className="text-link hover:underline" onClick={() => void conversations.refetch()}>
          Try Again
        </button>
      </p>
    );
  }

  if (conversations.data.length === 0) {
    return (
      <p className="px-2 py-1 text-[13px] text-muted-foreground">
        No messages yet.{" "}
        <button className="text-link hover:underline" onClick={onNewConversation}>
          Start a conversation
        </button>
      </p>
    );
  }

  return (
    <nav aria-label="Messages">
      <ul className="space-y-px">
        {conversations.data.map((conversation) => (
          <li key={conversation.id}>
            <ConversationRow conversation={conversation} active={conversation.id === activeId} />
          </li>
        ))}
      </ul>
    </nav>
  );
}

const ConversationRow = memo(function ConversationRow({
  conversation,
  active,
}: {
  conversation: ConversationSummary;
  active: boolean;
}) {
  const me = useCurrentUser();
  const key = roomKey({ type: "CONVERSATION", id: conversation.id });
  const presence = usePresence(conversation.participant.id);
  const typing = useTypists(key).length > 0;
  const unread = useUnread(key);
  const hasFailed = useOutboxStore((state) =>
    Object.values(state.items).some((i) => roomKey(i.room) === key && i.status === "failed")
  );

  const last = conversation.lastMessage;
  const fromMe = last?.senderId === me.id;

  return (
    <Link
      to={`/c/${conversation.id}`}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex items-center gap-2.5 rounded-lg py-2 pr-2 pl-4 outline-none transition-colors",
        "focus-visible:ring-2 focus-visible:ring-ring/40",
        active ? "bg-sidebar-accent" : "hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
      )}
    >
      {unread > 0 && (
        <span className="absolute top-1/2 left-1 size-2 -translate-y-1/2 rounded-full bg-primary" aria-hidden="true" />
      )}
      <UserAvatar
        user={conversation.participant}
        size="lg"
        presence={presence?.status === "OFFLINE" ? undefined : presence?.status}
        presenceRingClassName={active ? "ring-sidebar-accent" : "ring-sidebar"}
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-[14px] font-semibold">{conversation.participant.displayName}</span>
          {last && (
            <time dateTime={last.createdAt} className="ml-auto shrink-0 text-[12px] text-subtle-foreground tabular-nums">
              {shortStamp(last.createdAt)}
            </time>
          )}
        </span>
        <span className="mt-px line-clamp-2 text-[13px] leading-snug text-muted-foreground">
          {hasFailed ? (
            <span className="text-destructive">Not Delivered</span>
          ) : typing ? (
            <span className="italic">typing…</span>
          ) : last ? (
            <>
              {fromMe && "You: "}
              {plainText(last.content)}
            </>
          ) : (
            "No messages yet"
          )}
        </span>
        {unread > 0 && <span className="sr-only">{unread} unread</span>}
      </span>
    </Link>
  );
});
