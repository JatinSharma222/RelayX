import { memo } from "react";
import { Link } from "react-router";
import { MessageSquarePlus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import type { ConversationSummary } from "@/lib/api";
import { roomKey, useConversations } from "@/lib/queries";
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
      <div className="space-y-1 px-2" aria-busy="true" aria-label="Loading conversations">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-2 py-2.5">
            <Skeleton className="size-10 rounded-full bg-sidebar-accent" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-2/5 bg-sidebar-accent" />
              <Skeleton className="h-3 w-4/5 bg-sidebar-accent" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (conversations.isError) {
    return (
      <div className="px-4 py-8 text-center text-sm">
        <p className="text-muted-foreground">Couldn't load your conversations.</p>
        <Button
          variant="ghost"
          size="sm"
          className="mt-2"
          onClick={() => void conversations.refetch()}
          disabled={conversations.isFetching}
        >
          Try again
        </Button>
      </div>
    );
  }

  if (conversations.data.length === 0) {
    return (
      <div className="px-5 py-10 text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-brand text-brand-foreground">
          <MessageSquarePlus className="size-6" />
        </span>
        <p className="mt-4 font-semibold tracking-tight">No messages yet</p>
        <p className="mt-1 text-sm text-muted-foreground">Find someone by their username and say hello.</p>
        <Button variant="secondary" className="mt-5" onClick={onNewConversation}>
          Start a conversation
        </Button>
      </div>
    );
  }

  return (
    <nav aria-label="Direct messages">
      <ul className="space-y-0.5 px-2 pb-4">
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
        "group flex items-center gap-3 rounded-xl px-2 py-2 outline-none transition-colors",
        "hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50",
        active && "bg-sidebar-accent"
      )}
    >
      <UserAvatar
        user={conversation.participant}
        size="lg"
        presence={presence?.status}
        presenceRingClassName={active ? "ring-sidebar-accent" : "ring-chrome group-hover:ring-sidebar-accent"}
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn("truncate text-[15px]", unread ? "font-semibold" : "font-medium")}>
            {conversation.participant.displayName}
          </span>
          {last && (
            <time
              dateTime={last.createdAt}
              className={cn(
                "ml-auto shrink-0 text-[11px] tabular-nums",
                unread ? "font-medium text-brand-text" : "text-subtle-foreground"
              )}
            >
              {shortStamp(last.createdAt)}
            </time>
          )}
        </span>
        <span className="mt-0.5 flex items-center gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-[13px]", unread ? "text-foreground" : "text-muted-foreground")}>
            {hasFailed ? (
              <span className="text-destructive">Message not sent</span>
            ) : typing ? (
              <span className="font-medium text-brand-text">typing…</span>
            ) : last ? (
              <>
                {fromMe && <span className="text-subtle-foreground">You: </span>}
                {last.content}
              </>
            ) : (
              <span className="text-subtle-foreground italic">Say hello</span>
            )}
          </span>
          {unread > 0 && (
            <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-brand-foreground tabular-nums">
              {unread > 99 ? "99+" : unread}
              <span className="sr-only"> unread</span>
            </span>
          )}
        </span>
      </span>
    </Link>
  );
});
