import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Check, Pencil, Reply, Smile, X } from "lucide-react";
import { Limits } from "@repo/shared";

import { EmojiPicker } from "@/components/emoji-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentUser } from "@/features/auth/session";
import { messagesKey, roomKey, type MessagesData, type Room } from "@/lib/queries";
import { plainText } from "@/lib/rich-text";
import { cn } from "@/lib/utils";
import { editMessage, notifyTyping, sendMessage, stopTyping } from "@/realtime/sync";
import { useComposerStore } from "@/state/composer";
import { getDraft, setDraft } from "@/state/drafts";
import { useConnection } from "@/state/live";

import { useMentionPicker, type MentionCandidate } from "./mention-picker";

const MAX = Limits.MESSAGE_MAX_LENGTH;
const COUNTER_FROM = MAX - 500;
const TYPING_IDLE_MS = 2_000;


export function Composer({
  room,
  placeholder,
  resolveName,
  mentionCandidates = [],
}: {
  room: Room;
  placeholder: string;
  /** People who can be @mentioned here. */
  mentionCandidates?: MentionCandidate[];
  /** Display name for a user id (for "Replying to …"). */
  resolveName: (userId: string) => string;
}) {
  const me = useCurrentUser();
  const connection = useConnection();
  const key = roomKey(room);
  const [value, setValue] = useState(() => getDraft(me.id, key));
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queryClient = useQueryClient();
  const editing = useComposerStore((state) => state.editing[key]);
  const startEdit = useComposerStore((state) => state.startEdit);
  const cancelEdit = useComposerStore((state) => state.cancelEdit);
  const replying = useComposerStore((state) => state.replying[key]);
  const cancelReply = useComposerStore((state) => state.cancelReply);

  // Picking "Reply" puts the cursor in the composer.
  useEffect(() => {
    if (replying) textareaRef.current?.focus();
  }, [replying?.id]);

  // Entering edit mode swaps the draft out for the message; leaving brings it back.
  const editingId = editing?.messageId;
  useEffect(() => {
    const textarea = textareaRef.current;
    if (editing) {
      setValue(editing.content);
      requestAnimationFrame(() => {
        textarea?.focus();
        textarea?.setSelectionRange(editing.content.length, editing.content.length);
      });
    } else {
      setValue(getDraft(me.id, key));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  // Leaving the room abandons an unfinished edit or reply.
  useEffect(
    () => () => {
      cancelEdit(key);
      cancelReply(key);
    },
    [key, cancelEdit, cancelReply]
  );

  useEffect(() => {
    setValue(getDraft(me.id, key));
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
    if (editing) return; // edits aren't drafts and don't announce typing
    setDraft(me.id, key, next);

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

    if (editing) {
      if (trimmed !== editing.content) editMessage(room, editing.messageId, trimmed);
      cancelEdit(key);
      textareaRef.current?.focus();
      return;
    }

    if (idleTimer.current) clearTimeout(idleTimer.current);
    sendMessage(room, me.id, trimmed, replying);
    cancelReply(key);
    setValue("");
    setDraft(me.id, key, "");
    textareaRef.current?.focus();
  }

  /** ↑ in an empty composer edits your most recent message, like most chat apps. */
  function editLastMessage(): boolean {
    const latest = queryClient.getQueryData<MessagesData>(messagesKey(room))?.pages[0]?.messages ?? [];
    for (let i = latest.length - 1; i >= 0; i--) {
      const message = latest[i]!;
      if (message.senderId === me.id) {
        startEdit(key, { messageId: message.id, content: message.content });
        return true;
      }
    }
    return false;
  }

  const [emojiOpen, setEmojiOpen] = useState(false);

  /** Inserts text at the caret (replacing any selection) and puts the caret after it. */
  function insertAtCaret(text: string) {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? value.length;
    const end = textarea?.selectionEnd ?? value.length;
    update(value.slice(0, start) + text + value.slice(end));
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + text.length, start + text.length);
    });
  }

  const mention = useMentionPicker({
    textareaRef,
    value,
    setValue: update,
    candidates: mentionCandidates,
    excludeId: me.id,
  });

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (mention.onKeyDown(event)) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    } else if (event.key === "Escape" && (editing || replying)) {
      event.preventDefault();
      if (editing) cancelEdit(key);
      else cancelReply(key);
    } else if (event.key === "ArrowUp" && !value && !editing && editLastMessage()) {
      event.preventDefault();
    }
  }

  const offline = connection.status !== "open" && connection.status !== "idle";

  return (
    <form onSubmit={submit} className="shrink-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8">
      <div className="mx-auto max-w-3xl">
        {editing && (
          <div className="mb-1.5 flex items-center gap-2 px-4 text-xs text-muted-foreground">
            <Pencil className="size-3.5" />
            <span className="font-medium text-foreground">Editing message</span>
            <span className="hidden sm:inline">· Esc to cancel</span>
            <button
              type="button"
              onClick={() => cancelEdit(key)}
              aria-label="Cancel editing"
              className="ml-auto grid size-6 place-items-center rounded-full outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
        {replying && (
          <div className="mb-1.5 flex items-center gap-2 px-4 text-xs text-muted-foreground">
            <Reply className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">
              Replying to <span className="font-medium text-foreground">{resolveName(replying.senderId)}</span>
              {replying.content && <span> · {plainText(replying.content)}</span>}
            </span>
            <button
              type="button"
              onClick={() => cancelReply(key)}
              aria-label="Cancel reply"
              className="ml-auto grid size-6 shrink-0 place-items-center rounded-full outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
        <div
          className={cn(
            "relative flex items-end gap-1 rounded-[24px] bg-pill py-1.5 pr-1.5 pl-1.5 transition-shadow",
            "focus-within:ring-3 focus-within:ring-ring/15",
            tooLong && "ring-2 ring-destructive/60"
          )}
        >
          {mention.popup}
          <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
            <PopoverTrigger
              type="button"
              aria-label="Insert emoji"
              className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-black/[0.06] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:text-foreground dark:hover:bg-white/[0.08]"
            >
              <Smile className="size-5" />
            </PopoverTrigger>
            <PopoverContent
              side="top"
              align="start"
              className="w-auto"
              onCloseAutoFocus={(event) => event.preventDefault()}
            >
              <EmojiPicker
                onPick={(emoji) => {
                  setEmojiOpen(false);
                  insertAtCaret(emoji);
                }}
              />
            </PopoverContent>
          </Popover>
          <Textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => {
              update(e.target.value);
              mention.sync();
            }}
            onSelect={mention.sync}
            aria-autocomplete="list"
            aria-controls={mention.open ? "mention-suggestions" : undefined}
            aria-expanded={mention.open}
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
            aria-label={editing ? "Save edit" : "Send message"}
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-full transition-colors outline-none",
              "focus-visible:ring-3 focus-visible:ring-ring/50",
              canSend
                ? "bg-primary text-primary-foreground"
                : "bg-black/[0.06] text-subtle-foreground/60 dark:bg-white/[0.08]"
            )}
          >
            {editing ? <Check className="size-4" strokeWidth={2.5} /> : <ArrowUp className="size-4" strokeWidth={2.5} />}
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
