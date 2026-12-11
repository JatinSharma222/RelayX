import { useMemo, type ReactNode } from "react";
import { parseSearch } from "@repo/shared";

import { plainText } from "@/lib/rich-text";

/** Text before the first match, so a match deep in a long message is still visible. */
const LEAD_LENGTH = 60;

/** A message as plain text with the searched words marked, starting near the first match. */
export function HighlightedText({ text, query }: { text: string; query: string }): ReactNode {
  return useMemo(() => {
    const plain = plainText(text);
    const words = parseSearch(query).words.map((word) => word.replaceAll(".", "\\."));
    if (words.length === 0) return plain;

    // Like the search itself: the start of a word, whatever its case. Longest first, so "to" doesn't cut "today" short.
    words.sort((a, b) => b.length - a.length);
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])(?:${words.join("|")})`, "giu");

    const first = plain.search(pattern);
    const start = first > LEAD_LENGTH ? plain.indexOf(" ", first - LEAD_LENGTH) + 1 : 0;
    const shown = plain.slice(start);

    const parts: ReactNode[] = start > 0 ? ["… "] : [];
    let end = 0;
    for (const match of shown.matchAll(pattern)) {
      parts.push(shown.slice(end, match.index));
      end = match.index + match[0].length;
      parts.push(
        <mark key={match.index} className="rounded-[0.1875rem] bg-mention-chip px-px text-foreground">
          {match[0]}
        </mark>
      );
    }
    parts.push(shown.slice(end));
    return parts;
  }, [text, query]);
}
