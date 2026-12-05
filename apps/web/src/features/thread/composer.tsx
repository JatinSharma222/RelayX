import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp } from "lucide-react";
import { Limits } from "@repo/shared";

import { Textarea } from "@/components/ui/textarea";
import { useCurrentUser } from "@/features/auth/session";
import { roomKey, type Room } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { notifyTyping, sendMessage, stopTyping } from "@/realtime/sync";
import { useConnection } from "@/state/live";

const MAX = Limits.MESSAGE_MAX_LENGTH;
const COUNTER_FROM = MAX - 500;
const TYPING_IDLE_MS = 2_000;

/** Drafts survive switching rooms within the session. */
const drafts = new Map<string, string>();

export function Composer({ room, placeholder }: { room: Room; placeholder: string }) {
  const me = useCurrentUser();
  const connection = useConnection();
  const key = roomKey(room);
  const [value, setValue] = useState(() => drafts.get(key) ?? "");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setValue(drafts.get(key) ?? "");
    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    if (!isTouch) textareaRef.current?.focus();

    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      stopTyping(room);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const trimmed = value.trim();
  const tooLong = value.length > MAX;
  const canSend = trimmed.length > 0 && !tooLong;

  function update(next: string) {
    setValue(next);
    drafts.set(key, next);

    if (idleTimer.current) clearTimeout(idleTimer.current);
    if (next.trim()) {
      notifyTyping(room);
      idleTimer.current = setTimeout(() => stopTyping(room), TYPING_IDLE_MS);
    } else {
      stopTyping(room);
    }
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;

    if (idleTimer.current) clearTimeout(idleTimer.current);
    sendMessage(room, me.id, trimmed);
    setValue("");
    drafts.delete(key);
    textareaRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  const offline = connection.status !== "open" && connection.status !== "idle";

  return (
    <form onSubmit={submit} className="shrink-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8">
      <div className="mx-auto max-w-3xl">
        <div
          className={cn(
            "flex items-end gap-2 rounded-[24px] bg-pill py-1.5 pr-1.5 pl-5 transition-shadow",
            "focus-within:ring-3 focus-within:ring-ring/15",
            tooLong && "ring-2 ring-destructive/60"
          )}
        >
          <Textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => update(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={() => stopTyping(room)}
            rows={1}
            placeholder={placeholder}
            aria-label={placeholder}
            aria-invalid={tooLong || undefined}
            className="max-h-48 min-h-0 flex-1 resize-none border-0 bg-transparent px-0 py-1.5 text-[15px] shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send message"
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-full transition-colors outline-none",
              "focus-visible:ring-3 focus-visible:ring-ring/50",
              canSend
                ? "bg-primary text-primary-foreground"
                : "bg-black/[0.06] text-subtle-foreground/60 dark:bg-white/[0.08]"
            )}
          >
            <ArrowUp className="size-4" strokeWidth={2.5} />
          </button>
        </div>

        <div className="mt-1.5 flex min-h-4 items-center justify-between px-3 text-[11px] text-subtle-foreground">
          <span>
            {offline ? (
              "You're offline — messages will send when you reconnect."
            ) : (
              <span className="hidden sm:inline">
                <b className="font-medium">Enter</b> to send · <b className="font-medium">Shift + Enter</b> for a new line
              </span>
            )}
          </span>
          {value.length >= COUNTER_FROM && (
            <span className={cn("tabular-nums", tooLong && "text-destructive")} aria-live="polite">
              {value.length.toLocaleString()} / {MAX.toLocaleString()}
            </span>
          )}
        </div>
      </div>
    </form>
  );
}
