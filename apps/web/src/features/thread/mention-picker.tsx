import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";

import { UserAvatar } from "@/components/user-avatar";
import { cn } from "@/lib/utils";

export type MentionCandidate = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
};

const MAX_SUGGESTIONS = 6;
/** "@que" right before the caret, at the start or after whitespace. */
const TRIGGER = /(?:^|\s)@([a-z0-9_]{0,32})$/i;

type Trigger = { start: number; query: string };

/**
 * `@` autocomplete for a textarea. Returns the popup and a key handler that
 * must run first in the textarea's onKeyDown (it reports whether it handled
 * the key).
 */
export function useMentionPicker({
  textareaRef,
  value,
  setValue,
  candidates,
  excludeId,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  setValue: (next: string) => void;
  candidates: MentionCandidate[];
  excludeId: string;
}) {
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);
  const pendingCaret = useRef<number | null>(null);

  // Place the caret after an inserted mention in the same commit as the new text,
  // so fast typing right after picking isn't put in the wrong place.
  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (pendingCaret.current === null || !textarea) return;
    textarea.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [value, textareaRef]);

  const suggestions = useMemo(() => {
    if (!trigger) return [];
    const q = trigger.query.toLowerCase();
    return candidates
      .filter((c) => c.id !== excludeId)
      .filter((c) => !q || c.username.startsWith(q) || c.displayName.toLowerCase().includes(q))
      .slice(0, MAX_SUGGESTIONS);
  }, [trigger, candidates, excludeId]);

  const open = suggestions.length > 0;

  /** Re-read the text before the caret (call after input and caret moves). */
  function sync() {
    const textarea = textareaRef.current;
    if (!textarea || textarea.selectionStart !== textarea.selectionEnd) {
      setTrigger(null);
      return;
    }
    const before = textarea.value.slice(0, textarea.selectionStart);
    const match = TRIGGER.exec(before);
    if (!match) {
      setTrigger(null);
      return;
    }
    const next = { start: before.length - match[1]!.length - 1, query: match[1]! };
    setTrigger((current) => {
      if (current?.start !== next.start) setActive(0);
      return next;
    });
  }

  function pick(candidate: MentionCandidate) {
    const textarea = textareaRef.current;
    if (!trigger || !textarea) return;
    const caret = textarea.selectionStart;
    const insert = `@${candidate.username} `;
    const next = value.slice(0, trigger.start) + insert + value.slice(caret);
    pendingCaret.current = trigger.start + insert.length;
    setValue(next);
    setTrigger(null);
    textarea.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (!open) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + suggestions.length) % suggestions.length);
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      pick(suggestions[Math.min(active, suggestions.length - 1)]!);
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setTrigger(null);
      return true;
    }
    return false;
  }

  const popup = open ? (
    <div
      role="listbox"
      id="mention-suggestions"
      aria-label="Mention someone"
      className="absolute inset-x-0 bottom-full mb-2 overflow-hidden rounded-2xl border border-border bg-popover p-1 text-popover-foreground shadow-lg animate-in fade-in slide-in-from-bottom-1"
    >
      {suggestions.map((candidate, index) => (
        <button
          key={candidate.id}
          type="button"
          role="option"
          aria-selected={index === active}
          // Keep focus in the textarea.
          onMouseDown={(event) => event.preventDefault()}
          onMouseEnter={() => setActive(index)}
          onClick={() => pick(candidate)}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-sm",
            index === active && "bg-muted"
          )}
        >
          <UserAvatar user={candidate} size="sm" />
          <span className="truncate font-medium">{candidate.displayName}</span>
          <span className="truncate text-xs text-muted-foreground">@{candidate.username}</span>
        </button>
      ))}
    </div>
  ) : null;

  return { popup, open, sync, onKeyDown, activeId: open ? suggestions[active]?.id : undefined };
}
