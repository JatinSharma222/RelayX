import { CornerDownRight, Pin, PinOff } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UserAvatar } from "@/components/user-avatar";
import { useCurrentUser } from "@/features/auth/session";
import { usePins, type Room } from "@/lib/queries";
import { RichText } from "@/lib/rich-text";
import { fullTimestamp, shortStamp } from "@/lib/time";
import { setPin } from "@/realtime/sync";

import type { Sender } from "./message-list";
import { useShowInRoom } from "./use-open-message";

/** The room's pinned messages, most recently pinned first. */
export function PinsPanel({
  room,
  resolveSender,
}: {
  room: Room;
  resolveSender: (userId: string) => Sender;
}) {
  const me = useCurrentUser();
  const pins = usePins(room);
  const showInRoom = useShowInRoom();

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="space-y-2 p-3">
        {pins.isPending && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}

        {pins.isError && <p className="py-16 text-center text-muted-foreground">Couldn't load pinned messages.</p>}

        {pins.isSuccess && pins.data.length === 0 && (
          <div className="py-20 text-center">
            <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-foreground/[0.05] text-muted-foreground">
              <Pin className="size-5" />
            </span>
            <p className="mt-4 font-semibold">No pinned messages</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Pin important messages from their menu to keep them here.
            </p>
          </div>
        )}

        {pins.data?.map((message) => {
          const sender = resolveSender(message.senderId);
          const pinnedBy = message.pinnedBy ? (message.pinnedBy === me.id ? "you" : resolveSender(message.pinnedBy).displayName) : null;
          return (
            <article
              key={message.id}
              className="group/pin rounded-xl bg-glass-strong p-3 ring-1 ring-border"
            >
              <div className="flex items-start gap-3">
                <UserAvatar user={sender} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[0.875rem] font-semibold">{sender.displayName}</span>
                    <time
                      dateTime={message.createdAt}
                      title={fullTimestamp(message.createdAt)}
                      className="text-xs text-subtle-foreground tabular-nums"
                    >
                      {shortStamp(message.createdAt)}
                    </time>
                  </div>
                  <p className="mt-0.5 text-[0.875rem] leading-snug break-words whitespace-pre-wrap">
                    <RichText text={message.content} myUsername={me.username} linkClassName="text-link underline" />
                  </p>
                  {pinnedBy && (
                    <p className="mt-2 flex items-center gap-1 text-[length:max(0.6875rem,10px)] text-subtle-foreground">
                      <Pin className="size-3" /> Pinned by {pinnedBy}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover/pin:opacity-100 focus-within:opacity-100 pointer-coarse:-mr-1 pointer-coarse:flex-col pointer-coarse:opacity-100">
                  <PinAction label="Show in chat" onClick={() => void showInRoom(room, message)}>
                    <CornerDownRight className="size-4" />
                  </PinAction>
                  <PinAction label="Unpin" onClick={() => setPin(room, message.id, false)}>
                    <PinOff className="size-4" />
                  </PinAction>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function PinAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={label}
          className="grid size-8 touch:size-10 place-items-center rounded-full text-subtle-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30"
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
