import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp } from "lucide-react";
import { Limits } from "@repo/shared";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentUser } from "@/features/auth/session";
import { cn } from "@/lib/utils";
import { notifyTyping, sendMessage, stopTyping } from "@/realtime/sync";
import { useConnection } from "@/state/live";

const MAX = Limits.MESSAGE_MAX_LENGTH;
const COUNTER_FROM = MAX - 500;
const TYPING_IDLE_MS = 2_000;

/** Drafts survive switching conversations within the session. */
const drafts = new Map<string, string>();

export function Composer({
  conversationId,
  recipientName,
}: {
  conversationId: string;
  recipientName: string;
}) {
  const me = useCurrentUser();
  const connection = useConnection();
  const [value, setValue] = useState(() => drafts.get(conversationId) ?? "");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore the draft and focus when switching conversations.
  useEffect(() => {
    setValue(drafts.get(conversationId) ?? "");
    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    if (!isTouch) textareaRef.current?.focus();

    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      stopTyping(conversationId);
    };
  }, [conversationId]);

  const trimmed = value.trim();
  const tooLong = value.length > MAX;
  const canSend = trimmed.length > 0 && !tooLong;

  function update(next: string) {
    setValue(next);
    drafts.set(conversationId, next);

    if (idleTimer.current) clearTimeout(idleTimer.current);
    if (next.trim()) {
      notifyTyping(conversationId);
      idleTimer.current = setTimeout(() => stopTyping(conversationId), TYPING_IDLE_MS);
    } else {
      stopTyping(conversationId);
    }
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;

    if (idleTimer.current) clearTimeout(idleTimer.current);
    sendMessage(conversationId, me.id, trimmed);
    setValue("");
    drafts.delete(conversationId);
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
            "flex items-end gap-2 rounded-2xl bg-card p-1.5 pl-4 shadow-[0_0_0_1px_var(--border)] transition-shadow",
            "focus-within:shadow-[0_0_0_1px_var(--ring),0_0_0_4px_color-mix(in_srgb,var(--ring)_18%,transparent)]",
            tooLong && "shadow-[0_0_0_1px_var(--destructive)]"
          )}
        >
          <Textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => update(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={() => stopTyping(conversationId)}
            rows={1}
            placeholder={`Message ${recipientName}`}
            aria-label={`Message ${recipientName}`}
            aria-invalid={tooLong || undefined}
            className="max-h-48 min-h-0 flex-1 resize-none border-0 bg-transparent px-0 py-2 text-[15px] shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          <Button
            type="submit"
            size="icon"
            className="size-9 shrink-0 rounded-xl"
            disabled={!canSend}
            aria-label="Send message"
          >
            <ArrowUp className="size-4.5" />
          </Button>
        </div>

        <div className="mt-1.5 flex min-h-4 items-center justify-between px-2 text-xs text-subtle-foreground">
          <span>
            {offline
              ? "You're offline — messages will send when you reconnect."
              : <span className="hidden sm:inline">Enter to send · Shift + Enter for a new line</span>}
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
