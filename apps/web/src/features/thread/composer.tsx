import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  AtSign,
  Bold,
  Check,
  Code,
  CodeXml,
  Ellipsis,
  Italic,
  Link2,
  List,
  Paperclip,
  Pencil,
  Smile,
  Strikethrough,
  Type,
  X,
  Zap,
} from "lucide-react";
import { Limits, type ReplyPreview } from "@repo/shared";

import { EmojiPicker } from "@/components/emoji-picker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCurrentUser } from "@/features/auth/session";
import { isPastHistory, messagesKey, roomKey, type MessagesData, type Room } from "@/lib/queries";
import { COARSE, matchesMedia, PHONE, TOUCH } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { editMessage, notifyTyping, sendMessage, stopTyping } from "@/realtime/sync";
import { useComposerStore } from "@/state/composer";
import { getDraft, setDraft } from "@/state/drafts";
import { useConnection } from "@/state/live";

import { useMentionPicker, type MentionCandidate } from "./mention-picker";

const MAX = Limits.MESSAGE_MAX_LENGTH;
const COUNTER_FROM = MAX - 500;
const TYPING_IDLE_MS = 2_000;
const FORMATTING_KEY = "relayx:composer-formatting";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl";

/**
 * The message box: a card with the text area on top and a toolbar strip below.
 * `thread` mode (the thread panel) replies into a thread, keeps its own draft
 * and shows a compact toolbar.
 */
export function Composer({
  room,
  placeholder,
  mentionCandidates = [],
  thread,
  className,
}: {
  room: Room;
  placeholder: string;
  /** People who can be @mentioned here. */
  mentionCandidates?: MentionCandidate[];
  /** Thread mode: every message replies to this root; a separate draft, no edit mode. */
  thread?: ReplyPreview;
  className?: string;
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
  const [showFormatting, setShowFormatting] = useFormattingToggle();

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

  // Leaving the room abandons an unfinished edit.
  useEffect(
    () => () => {
      if (!thread) cancelEdit(key);
    },
    [key, thread, cancelEdit]
  );

  useEffect(() => {
    setValue(getDraft(me.id, draftKey));
    if (!matchesMedia(COARSE)) textareaRef.current?.focus();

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
    sendMessage(room, me.id, trimmed, thread);
    setValue("");
    setDraft(me.id, draftKey, "");
    textareaRef.current?.focus();
  }

  /** ↑ in an empty composer edits your most recent message, like most chat apps. */
  function editLastMessage(): boolean {
    if (thread) return false;
    if (isPastHistory(queryClient, room)) return false;
    const latest = queryClient.getQueryData<MessagesData>(messagesKey(room))?.pages[0]?.messages ?? [];
    for (let i = latest.length - 1; i >= 0; i--) {
      const message = latest[i]!;
      if (message.senderId === me.id && !message.replyTo) {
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

  const selectionIsMultiline = () => {
    const textarea = textareaRef.current;
    return Boolean(textarea && value.slice(textarea.selectionStart, textarea.selectionEnd).includes("\n"));
  };

  const format = {
    bold: () => wrapSelection("**", "**"),
    italic: () => wrapSelection("_", "_"),
    strike: () => wrapSelection("~~", "~~"),
    code: () => (selectionIsMultiline() ? wrapSelection("```\n", "\n```") : wrapSelection("`", "`")),
    codeBlock: () => wrapSelection("```\n", "\n```"),
    // Links are recognised automatically; this starts one at the caret.
    link: () => wrapSelection("https://"),
    list: bulletLines,
    mention: () => wrapSelection("@", "", mention.sync),
  };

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
    const mod = event.metaKey || event.ctrlKey;
    if (mod && !event.altKey) {
      const k = event.key.toLowerCase();
      const action = k === "b" ? format.bold : k === "i" ? format.italic : k === "x" && event.shiftKey ? format.strike : null;
      if (action) {
        event.preventDefault();
        action();
        return;
      }
    }
    // Phone keyboards have no handy Shift+Enter: Return is a new line there, the button sends.
    if (event.key === "Enter" && !event.shiftKey && !(matchesMedia(PHONE) && matchesMedia(COARSE))) {
      event.preventDefault();
      submit();
    } else if (event.key === "Escape" && editing) {
      event.preventDefault();
      cancelEdit(key);
    } else if (event.key === "ArrowUp" && !value && !editing && editLastMessage()) {
      event.preventDefault();
    }
  }

  const offline = connection.status !== "open" && connection.status !== "idle";

  const status = offline ? (
    "Offline — will send when you reconnect"
  ) : value.length >= COUNTER_FROM ? (
    <span className={cn("tabular-nums", tooLong && "text-destructive")} aria-live="polite">
      {value.length.toLocaleString()} / {MAX.toLocaleString()}
    </span>
  ) : null;

  const sendButton = (
    <button
      type="submit"
      disabled={!canSend}
      aria-label={editing ? "Save edit" : "Send message"}
      className={cn(
        "ml-1 grid size-6 max-md:order-2 touch:size-9 touch:[&_svg]:size-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground outline-none transition-[opacity,transform] duration-150",
        "focus-visible:ring-3 focus-visible:ring-ring/50",
        canSend ? "scale-100 opacity-100" : "pointer-events-none scale-75 opacity-0"
      )}
    >
      {editing ? <Check className="size-4" strokeWidth={2.5} /> : <ArrowUp className="size-4" strokeWidth={2.5} />}
    </button>
  );

  return (
    <form
      onSubmit={submit}
      className={cn("@container/composer shrink-0 px-gutter pt-1 pb-[max(1rem,env(safe-area-inset-bottom))] max-md:px-2.5 max-md:pb-[max(0.625rem,env(safe-area-inset-bottom))] in-data-keyboard:pb-2", className)}
    >
      <div
        className={cn(
          "relative overflow-visible rounded-composer bg-glass-strong ring-1 ring-input backdrop-blur-xl transition-shadow",
          "focus-within:ring-foreground/30",
          tooLong && "ring-2 ring-destructive/60"
        )}
      >
        {mention.popup}

        {editing && (
          <div className="mx-2 mt-2 flex items-center gap-2 rounded-row bg-pill py-1.5 pr-1.5 pl-3 text-meta text-muted-foreground">
            <Pencil className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium text-foreground">Editing message</span>
              <span className="hidden sm:inline"> · Esc to cancel</span>
            </span>
            <button
              type="button"
              onClick={() => cancelEdit(key)}
              aria-label="Cancel editing"
              className="grid size-6 shrink-0 place-items-center rounded-full outline-none touch:size-9 hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <X className="size-3.5" />
            </button>
          </div>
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
          className={cn(
            "max-h-48 w-full resize-none border-0 bg-transparent px-4 text-body shadow-none placeholder:text-subtle-foreground focus-visible:ring-0 dark:bg-transparent",
            thread ? "min-h-10 pt-3 pb-1.5" : "min-h-12 pt-3 pb-2",
            "[@media(height<30rem)]:max-h-20 [@media(height<30rem)]:min-h-10 [@media(height<30rem)]:pt-2"
          )}
        />

        {/* Toolbar strip, a shade darker than the text area. */}
        <div className="flex flex-wrap items-center gap-0.5 rounded-b-composer border-t border-hairline bg-foreground/[0.03] px-1.5 py-1">
          {thread ? (
            <>
              <ToolButton label="Code" onClick={format.code}>
                <CodeXml />
              </ToolButton>
              <ToolButton label="Link" onClick={format.link}>
                <Link2 />
              </ToolButton>
              <ToolButton label="Bulleted list" onClick={format.list}>
                <List />
              </ToolButton>
              <MoreFormatting
                items={[
                  { label: "Bold", hint: `${MOD} B`, icon: <Bold />, onSelect: format.bold },
                  { label: "Italic", hint: `${MOD} I`, icon: <Italic />, onSelect: format.italic },
                  { label: "Strikethrough", hint: `${MOD} ⇧ X`, icon: <Strikethrough />, onSelect: format.strike },
                  { label: "Mention someone", icon: <AtSign />, onSelect: format.mention },
                ]}
              />
              <span className="ml-auto truncate pr-1 text-meta text-subtle-foreground">{status}</span>
              {sendButton}
            </>
          ) : (
            <>
              <ShortcutsButton />
              {showFormatting && (
                // Its own row above the strip when the composer is narrow.
                <div className="flex items-center gap-0.5 @max-[32rem]/composer:order-first @max-[32rem]/composer:basis-full">
                  <span className="mx-1 h-4 w-px bg-hairline pointer-coarse:hidden @max-[32rem]/composer:hidden" aria-hidden="true" />
                  <ToolButton label={`Bold (${MOD} B)`} onClick={format.bold}>
                    <Bold />
                  </ToolButton>
                  <ToolButton label={`Italic (${MOD} I)`} onClick={format.italic}>
                    <Italic />
                  </ToolButton>
                  <ToolButton label={`Strikethrough (${MOD} ⇧ X)`} onClick={format.strike}>
                    <Strikethrough />
                  </ToolButton>
                  <ToolButton label="Code" onClick={format.code}>
                    <CodeXml />
                  </ToolButton>
                  <ToolButton label="Link" onClick={format.link}>
                    <Link2 />
                  </ToolButton>
                  <ToolButton label="Bulleted list" onClick={format.list}>
                    <List />
                  </ToolButton>
                  <MoreFormatting items={[{ label: "Code block", icon: <Code />, onSelect: format.codeBlock }]} />
                </div>
              )}

              <span className="min-w-0 flex-1 truncate pr-2 text-right text-meta text-subtle-foreground max-md:order-1">{status}</span>

              <ToolButton
                label={showFormatting ? "Hide formatting" : "Show formatting"}
                onClick={() => setShowFormatting(!showFormatting)}
                pressed={showFormatting}
              >
                <Type />
              </ToolButton>
              <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <PopoverTrigger type="button" aria-label="Insert emoji" className={TOOL}>
                      <Smile />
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
              <ToolButton label="Mention someone" onClick={format.mention}>
                <AtSign />
              </ToolButton>
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* Attachments aren't supported by the backend yet. */}
                  <span tabIndex={0} className={cn(TOOL, "touch:hidden cursor-not-allowed opacity-50 hover:bg-transparent")} aria-label="Attach a file (coming soon)">
                    <Paperclip />
                  </span>
                </TooltipTrigger>
                <TooltipContent>Attachments are coming soon</TooltipContent>
              </Tooltip>
              {sendButton}
            </>
          )}
        </div>
      </div>
    </form>
  );
}

/** Aa: show or hide the formatting buttons, remembered across visits. Touch screens start without them. */
function useFormattingToggle(): [boolean, (show: boolean) => void] {
  const [show, setShow] = useState(() => {
    try {
      const saved = localStorage.getItem(FORMATTING_KEY);
      return saved ? saved !== "hidden" : !matchesMedia(TOUCH);
    } catch {
      return true;
    }
  });
  return [
    show,
    (next) => {
      setShow(next);
      try {
        localStorage.setItem(FORMATTING_KEY, next ? "shown" : "hidden");
      } catch {
        /* storage unavailable */
      }
    },
  ];
}

const TOOL = cn(
  "grid size-control shrink-0 place-items-center rounded-row text-subtle-foreground outline-none transition-colors [&_svg]:size-icon",
  "hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40",
  "aria-pressed:text-foreground data-[state=open]:bg-row-active data-[state=open]:text-foreground"
);

function ToolButton({
  label,
  onClick,
  pressed,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={pressed}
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

/** "…": the formatting that doesn't fit in the strip. */
function MoreFormatting({
  items,
}: {
  items: { label: string; hint?: string; icon: ReactNode; onSelect: () => void }[];
}) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger type="button" aria-label="More formatting" className={TOOL}>
            <Ellipsis />
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>More formatting</TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="top" align="start" className="w-52" onCloseAutoFocus={(event) => event.preventDefault()}>
        {items.map((item) => (
          <DropdownMenuItem key={item.label} onSelect={item.onSelect}>
            {item.icon}
            {item.label}
            {item.hint && <span className="ml-auto text-xs text-subtle-foreground">{item.hint}</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Send", "Enter"],
  ["New line", "⇧ Enter"],
  ["Edit your last message", "↑"],
  ["Cancel editing", "Esc"],
  ["Bold", `${MOD} B`],
  ["Italic", `${MOD} I`],
  ["Strikethrough", `${MOD} ⇧ X`],
  ["Search", `${MOD} K`],
];

/** ⚡: the composer's keyboard shortcuts. */
function ShortcutsButton() {
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger type="button" aria-label="Shortcuts" className={cn(TOOL, "touch:hidden")}>
            <Zap />
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Shortcuts</TooltipContent>
      </Tooltip>
      <PopoverContent side="top" align="start" className="w-64 p-3" onCloseAutoFocus={(event) => event.preventDefault()}>
        <p className="mb-2 text-meta font-medium text-muted-foreground">Shortcuts</p>
        <dl className="space-y-1.5 text-[0.8125rem]">
          {SHORTCUTS.map(([label, keys]) => (
            <div key={label} className="flex items-center justify-between gap-3">
              <dt>{label}</dt>
              <dd>
                <Kbd>{keys}</Kbd>
              </dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
