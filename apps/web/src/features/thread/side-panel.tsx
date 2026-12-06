import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCurrentUser } from "@/features/auth/session";
import { roomKey, useMessages, type Room } from "@/lib/queries";
import { buildThreadIndex } from "@/lib/threads";
import { cn } from "@/lib/utils";
import { useSidePanelStore } from "@/state/side-panel";

import { Composer } from "./composer";
import type { MentionCandidate } from "./mention-picker";
import { MessageActionsProvider } from "./message-actions";
import { MessageRow, useDisplayMessages, type Sender } from "./message-list";

/**
 * The room's right-hand panel (thread, pins, members, details). Inline beside
 * the room on wide screens; on narrow ones it slides over the room.
 */
export function SidePanelFrame({
  room,
  title,
  subtitle,
  children,
}: {
  room: Room;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  const close = useSidePanelStore((state) => state.close);

  return (
    <aside
      aria-label={title}
      className={cn(
        "flex w-full shrink-0 flex-col border-l border-border sm:w-96 lg:w-[22rem] xl:w-96",
        "max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:bg-background/95 max-lg:shadow-[-16px_0_48px_rgb(0_0_0/0.18)] max-lg:backdrop-blur-2xl",
        "animate-in fade-in slide-in-from-right-4 duration-200 motion-reduce:animate-none"
      )}
    >
      <header className="flex h-15 shrink-0 items-center gap-2 border-b border-border pr-3 pl-5">
        <h2 className="shrink-0 text-[15px] font-semibold">{title}</h2>
        {subtitle && <span className="min-w-0 truncate text-[13px] text-subtle-foreground">{subtitle}</span>}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => close(roomKey(room))}
              aria-label={`Close ${title.toLowerCase()}`}
              className="ml-auto grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground ring-1 ring-border outline-none transition-colors hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <X className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Close</TooltipContent>
        </Tooltip>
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
  const history = useMessages(room);
  const messages = useDisplayMessages(room, history.data);
  const replies = useMemo(() => buildThreadIndex(messages).replies.get(rootId) ?? [], [messages, rootId]);
  const root = messages.find((message) => message.key === rootId);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Follow the conversation: new replies scroll into view.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [replies.length]);

  if (!root) {
    return (
      <SidePanelFrame room={room} title="Thread" subtitle={roomLabel}>
        <p className="p-6 text-center text-sm text-muted-foreground">
          {history.isPending ? "Loading…" : "This message isn't available any more."}
        </p>
      </SidePanelFrame>
    );
  }

  return (
    <SidePanelFrame room={room} title="Thread" subtitle={roomLabel}>
      <MessageActionsProvider
        room={room}
        myId={me.id}
        canModerate={canModerate}
        resolveName={(userId) => resolveSender(userId).displayName}
      >
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-3 pb-4" role="log" aria-label="Thread">
          <MessageRow message={root} sender={resolveSender(root.senderId)} header anchor={false} />

          <div className="my-2 flex items-center gap-3 px-5" role="separator">
            <span className="shrink-0 text-[12px] font-medium text-subtle-foreground">
              {replies.length === 0 ? "No replies yet" : `${replies.length} ${replies.length === 1 ? "reply" : "replies"}`}
            </span>
            <span className="h-px flex-1 bg-border" />
          </div>

          {replies.map((message, i) => (
            <MessageRow
              key={message.key}
              message={message}
              sender={resolveSender(message.senderId)}
              header={i === 0 || replies[i - 1]!.senderId !== message.senderId}
              anchor={false}
              hideQuoteOf={rootId}
            />
          ))}
        </div>

        <Composer
          room={room}
          thread={{ id: root.key, senderId: root.senderId, content: root.content.slice(0, 200), deleted: false }}
          placeholder="Reply…"
          resolveName={(userId) => resolveSender(userId).displayName}
          mentionCandidates={mentionCandidates}
          className="px-3 sm:px-3"
        />
      </MessageActionsProvider>
    </SidePanelFrame>
  );
}
