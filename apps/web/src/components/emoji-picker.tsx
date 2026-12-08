import { useMemo, useState } from "react";
import { Search } from "lucide-react";

import { EMOJI_CATEGORIES, type EmojiEntry } from "@/lib/emoji-data";
import { COARSE, matchesMedia } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

const RECENT_KEY = "relayx:recent-emoji";
const RECENT_MAX = 16;

function loadRecent(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((e): e is string => typeof e === "string") : [];
  } catch {
    return [];
  }
}

function rememberRecent(emoji: string): void {
  try {
    const next = [emoji, ...loadRecent().filter((e) => e !== emoji)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}

const ALL = EMOJI_CATEGORIES.flatMap((c) => c.emojis);
const BY_EMOJI = new Map(ALL.map((e) => [e.emoji, e]));

/** Searchable emoji grid with a "Recent" row. Put it inside a popover or sheet. */
export function EmojiPicker({ onPick, className }: { onPick: (emoji: string) => void; className?: string }) {
  const [query, setQuery] = useState("");
  const [recent] = useState(loadRecent);
  const [hovered, setHovered] = useState<EmojiEntry | null>(null);

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      const matches = ALL.filter((e) => e.keywords.split(" ").some((word) => word.startsWith(q)));
      return [{ name: "Results", emojis: matches }];
    }
    const recentEntries = recent.map((e) => BY_EMOJI.get(e) ?? { emoji: e, name: "", keywords: "" });
    return [...(recentEntries.length ? [{ name: "Recent", emojis: recentEntries }] : []), ...EMOJI_CATEGORIES];
  }, [query, recent]);

  function pick(emoji: string) {
    rememberRecent(emoji);
    onPick(emoji);
  }

  return (
    <div className={cn("flex w-[min(19rem,calc(100vw-2.5rem))] flex-col", className)}>
      <label className="flex h-9 items-center gap-2 rounded-full bg-pill px-3 text-sm">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus={!matchesMedia(COARSE)} // don't pop up the keyboard
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            const first = sections[0]?.emojis[0];
            if (e.key === "Enter" && query && first) {
              e.preventDefault();
              pick(first.emoji);
            }
          }}
          placeholder="Search emoji"
          aria-label="Search emoji"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
        />
      </label>

      <div className="mt-2 h-64 overflow-y-auto overscroll-contain pr-1">
        {sections.every((s) => s.emojis.length === 0) && (
          <p className="py-8 text-center text-sm text-muted-foreground">No emoji found</p>
        )}
        {sections.map(
          (section) =>
            section.emojis.length > 0 && (
              <section key={section.name} aria-label={section.name}>
                <h3 className="sticky top-0 z-10 bg-popover/95 px-1 py-1 text-[length:max(0.6875rem,10px)] font-semibold text-subtle-foreground">
                  {section.name}
                </h3>
                <div className="grid grid-cols-8">
                  {section.emojis.map((entry) => (
                    <button
                      key={`${section.name}-${entry.emoji}`}
                      type="button"
                      onClick={() => pick(entry.emoji)}
                      onMouseEnter={() => setHovered(entry)}
                      onFocus={() => setHovered(entry)}
                      aria-label={entry.name || entry.emoji}
                      className={cn(
                        "grid aspect-square place-items-center rounded-lg text-[1.375rem] leading-none outline-none",
                        "hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40"
                      )}
                    >
                      {entry.emoji}
                    </button>
                  ))}
                </div>
              </section>
            )
        )}
      </div>

      <div className="mt-1 flex h-7 items-center gap-2 border-t border-border px-1 pt-1 text-xs text-muted-foreground">
        {hovered ? (
          <>
            <span className="text-lg leading-none">{hovered.emoji}</span>
            <span className="truncate">{hovered.name.replace(/_/g, " ")}</span>
          </>
        ) : (
          <span>Pick an emoji</span>
        )}
      </div>
    </div>
  );
}
