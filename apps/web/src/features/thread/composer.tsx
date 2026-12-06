import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUp, AtSign, Bold, Check, Code, Italic, List, Pencil, Reply, Smile, Strikethrough, X } from "lucide-react";
import { Limits, type ReplyPreview } from "@repo/shared";

import { EmojiPicker } from "@/components/emoji-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
  thread,
  className,
}: {
  room: Room;
  /** Thread mode: every message replies to this root; a separate draft, no edit/reply modes. */
  thread?: ReplyPreview;
  className?: string;
  placeholder: string;
  /** People who can be @mentioned here. */
  mentionCandidates?: MentionCandidate[];
  /** Display name for a user id (for "Replying to …"). */
  resolveName: (userId: string) => string;
}) {
  const me = useCurrentUser();
  const connection = useConnection();
  const key = roomKey(room);
  const draftKey = thread ? `${key}#thread:${thread.id}` : key;
  const [value, setValue] = useState(() => getDraft(me.id, draftKey));
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queryClient = useQueryClient();
  const editing = useComposerStore((state) => (thread ? undefined : state.editing[key]));
  const startEdit = useComposerStore((state) => state.startEdit);
  const cancelEdit = useComposerStore((state) => state.cancelEdit);
  const replying = useComposerStore((state) => (thread ? undefined : state.replying[key]));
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
      setValue(getDraft(me.id, draftKey));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId]);

  // Leaving the room abandons an unfinished edit or reply.
  useEffect(
    () => () => {
      if (thread) return;
      cancelEdit(key);
      cancelReply(key);
    },
    [key, thread, cancelEdit, cancelReply]
  );

  useEffect(() => {
    setValue(getDraft(me.id, draftKey));
    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    if (!isTouch) textareaRef.current?.focus();

    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
      stopTyping(room);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  const trimmed = value.trim();
  const tooLong = value.length > MAX;
  const canSend = trimmed.length > 0 && !tooLong;

  function update(next: string) {
    setValue(next);
    if (editing) return; // edits aren't drafts and don't announce typing
    setDraft(me.id, draftKey, next);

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
    sendMessage(room, me.id, trimmed, thread ?? replying);
    if (!thread) cancelReply(key);
    setValue("");
    setDraft(me.id, draftKey, "");
    textareaRef.current?.focus();
  }

  /** ↑ in an empty composer edits your most recent message, like most chat apps. */
  function editLastMessage(): boolean {
    if (thread) return false;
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

  /**
   * Wraps the selection in `before`/`after` (or inserts them at the caret)
   * and selects the wrapped text — so B, </> and @ behave like an editor.
   */
  function wrapSelection(before: string, after = "", onDone?: () => void) {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? value.length;
    const end = textarea?.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    update(value.slice(0, start) + before + selected + after + value.slice(end));
    requestAnimationFrame(() => {
      textarea?.focus();
      if (selected) textarea?.setSelectionRange(start + before.length, end + before.length);
      else textarea?.setSelectionRange(start + before.length, start + before.length);
      onDone?.();
    });
  }

  const insertAtCaret = (text: string) => wrapSelection(text);

  /** Starts each selected line (or the caret's line) with "• ". */
  function bulletLines() {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? value.length;
    const end = textarea?.selectionEnd ?? value.length;
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const block = value.slice(lineStart, end);
    const bulleted = block
      .split("\n")
      .map((line) => (line.startsWith("• ") ? line : `• ${line}`))
      .join("\n");
    update(value.slice(0, lineStart) + bulleted + value.slice(end));
    const caret = lineStart + bulleted.length;
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(caret, caret);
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

  const selectionIsMultiline = () => {
    const textarea = textareaRef.current;
    return Boolean(textarea && value.slice(textarea.selectionStart, textarea.selectionEnd).includes("\n"));
  };

  return (
    <form
      onSubmit={submit}
      className={cn("shrink-0 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5", className)}
    >
      <div>
        <div
          className={cn(
            "relative rounded-2xl bg-glass-strong shadow-[0_1px_2px_rgb(0_0_0/0.05),0_8px_24px_rgb(0_0_0/0.06)] ring-1 ring-input backdrop-blur-xl transition-shadow",
            "focus-within:ring-foreground/30",
            tooLong && "ring-2 ring-destructive/60"
          )}
        >
          {mention.popup}

          {editing && (
            <ComposerBanner icon={<Pencil className="size-3.5" />} onCancel={() => cancelEdit(key)} cancelLabel="Cancel editing">
              <span className="font-medium text-foreground">Editing message</span>
              <span className="hidden sm:inline"> · Esc to cancel</span>
            </ComposerBanner>
          )}
          {replying && (
            <ComposerBanner icon={<Reply className="size-3.5" />} onCancel={() => cancelReply(key)} cancelLabel="Cancel reply">
              Replying to <span className="font-medium text-foreground">{resolveName(replying.senderId)}</span>
              {replying.content && <span> · {plainText(replying.content)}</span>}
            </ComposerBanner>
          )}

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
            className="max-h-48 min-h-12 w-full resize-none border-0 bg-transparent px-4 pt-3.5 pb-1 text-[15px] shadow-none focus-visible:ring-0 dark:bg-transparent"
          />

          <div className="flex items-center gap-0.5 px-2 pb-2">
            <ToolButton label="Bold" onClick={() => wrapSelection("**", "**")}>
              <Bold className="size-[17px]" />
            </ToolButton>
            <ToolButton label="Italic" onClick={() => wrapSelection("_", "_")}>
              <Italic className="size-[17px]" />
            </ToolButton>
            <ToolButton label="Strikethrough" onClick={() => wrapSelection("~~", "~~")}>
              <Strikethrough className="size-[17px]" />
            </ToolButton>
            <ToolButton
              label="Code"
              onClick={() => (selectionIsMultiline() ? wrapSelection("```\n", "\n```") : wrapSelection("`", "`"))}
            >
              <Code className="size-[17px]" />
            </ToolButton>
            <ToolButton label="Bulleted list" onClick={bulletLines} className="max-sm:hidden">
              <List className="size-[17px]" />
            </ToolButton>

            <span className="ml-auto" />
            <span className="hidden pr-2 text-[11px] text-subtle-foreground sm:inline">
              {offline ? (
                "Offline — will send when you reconnect"
              ) : value.length >= COUNTER_FROM ? (
                <span className={cn("tabular-nums", tooLong && "text-destructive")} aria-live="polite">
                  {value.length.toLocaleString()} / {MAX.toLocaleString()}
                </span>
              ) : null}
            </span>

            <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger type="button" aria-label="Insert emoji" className={TOOL}>
                    <Smile className="size-[17px]" />
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent>Emoji</TooltipContent>
              </Tooltip>
              <PopoverContent
                side="top"
                align="end"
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
            <ToolButton label="Mention someone" onClick={() => wrapSelection("@", "", mention.sync)}>
              <AtSign className="size-[17px]" />
            </ToolButton>
            <button
              type="submit"
              disabled={!canSend}
              aria-label={editing ? "Save edit" : "Send message"}
              className={cn(
                "ml-1 grid size-8 shrink-0 place-items-center rounded-[10px] transition-colors outline-none",
                "focus-visible:ring-3 focus-visible:ring-ring/50",
                canSend ? "bg-primary text-primary-foreground" : "bg-foreground/[0.06] text-subtle-foreground/60"
              )}
            >
              {editing ? <Check className="size-4" strokeWidth={2.5} /> : <ArrowUp className="size-4" strokeWidth={2.5} />}
            </button>
          </div>
        </div>
        {offline && (
          <p className="mt-1.5 px-3 text-[11px] text-subtle-foreground sm:hidden">
            You're offline — messages will send when you reconnect.
          </p>
        )}
      </div>
    </form>
  );
}

const TOOL = cn(
  "grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors",
  "hover:bg-row-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 data-[state=open]:bg-row-active data-[state=open]:text-foreground"
);

function ToolButton({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          // Keep the textarea's selection when clicking.
          onMouseDown={(event) => event.preventDefault()}
          onClick={onClick}
          className={cn(TOOL, className)}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function ComposerBanner({
  icon,
  children,
  onCancel,
  cancelLabel,
}: {
  icon: ReactNode;
  children: ReactNode;
  onCancel: () => void;
  cancelLabel: string;
}) {
  return (
    <div className="mx-2 mt-2 flex items-center gap-2 rounded-xl bg-foreground/[0.04] py-1.5 pr-1.5 pl-3 text-xs text-muted-foreground">
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <button
        type="button"
        onClick={onCancel}
        aria-label={cancelLabel}
        className="grid size-6 shrink-0 place-items-center rounded-full outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}
