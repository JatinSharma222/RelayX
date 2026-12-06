import type { ReactNode } from "react";

/**
 * Light, chat-style formatting for message text — no HTML is ever parsed:
 *
 *   ```code block```   `inline code`   **bold**   *italic* / _italic_
 *   ~~strike~~         http(s)://… and www.… links   @mentions
 *
 * Code (block or inline) is shown verbatim; everything else may nest.
 */
export function RichText({
  text,
  linkClassName,
  myUsername,
}: {
  text: string;
  linkClassName?: string;
  /** `@you` mentions get extra emphasis. */
  myUsername?: string;
}): ReactNode {
  const options = { linkClassName, myUsername };
  const parts: ReactNode[] = [];
  const fence = /```(?:[\w+-]*\n)?([\s\S]*?)```/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = fence.exec(text))) {
    if (match.index > last) parts.push(...inline(text.slice(last, match.index), options, `t${last}`));
    parts.push(
      <pre
        key={`pre${match.index}`}
        className="my-1 overflow-x-auto rounded-lg bg-current/8 px-2.5 py-2 font-mono text-[0.8125rem] leading-snug whitespace-pre"
      >
        <code>{match[1]!.replace(/\n$/, "")}</code>
      </pre>
    );
    last = match.index + match[0].length;
  }

  if (last < text.length) parts.push(...inline(text.slice(last), options, `t${last}`));
  return parts;
}

// Order matters: earlier alternatives win when two start at the same index.
const INLINE = new RegExp(
  [
    /`([^`\n]+)`/.source, // 1: code
    /\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*/.source, // 2: bold
    /~~(?=\S)([\s\S]+?)(?<=\S)~~/.source, // 3: strike
    /(?<![\w*])\*(?=[^\s*])([\s\S]+?)(?<=[^\s*])\*(?![\w*])/.source, // 4: italic *
    /(?<![\w_])_(?=[^\s_])([\s\S]+?)(?<=[^\s_])_(?![\w_])/.source, // 5: italic _
    /\b((?:https?:\/\/|www\.)[^\s<>"]+)/.source, // 6: link
    /(?<![\w@])@([a-z0-9_]{3,32})\b/.source, // 7: mention
  ].join("|"),
  "g"
);

/** Mentions that address the whole room. */
const ROOM_MENTIONS = new Set(["channel", "here", "everyone"]);

type InlineOptions = { linkClassName?: string; myUsername?: string };

function inline(text: string, options: InlineOptions, keyPrefix: string): ReactNode[] {
  const { linkClassName } = options;
  const out: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  const pattern = new RegExp(INLINE.source, "g");

  while ((match = pattern.exec(text))) {
    const key = `${keyPrefix}-${match.index}`;
    let consumed = match[0];
    let node: ReactNode;

    if (match[1] !== undefined) {
      node = (
        <code key={key} className="rounded-[0.3125rem] bg-current/10 px-1 py-px font-mono text-[0.88em]">
          {match[1]}
        </code>
      );
    } else if (match[2] !== undefined) {
      node = <strong key={key} className="font-semibold">{inline(match[2], options, key)}</strong>;
    } else if (match[3] !== undefined) {
      node = <s key={key}>{inline(match[3], options, key)}</s>;
    } else if (match[4] !== undefined || match[5] !== undefined) {
      node = <em key={key}>{inline((match[4] ?? match[5])!, options, key)}</em>;
    } else if (match[7] !== undefined) {
      const name = match[7];
      if (ROOM_MENTIONS.has(name)) {
        // @channel / @here / @everyone: a tinted chip.
        node = (
          <span key={key} className="rounded-chip bg-mention-chip px-1 py-px font-medium text-mention-chip-foreground">
            @{name}
          </span>
        );
      } else {
        // @user: blue text; a faint tint when it's you.
        const isMe = name === options.myUsername;
        node = (
          <span key={key} className={isMe ? "rounded-chip bg-link/15 px-0.5 text-link" : "text-link"}>
            @{name}
          </span>
        );
      }
    } else {
      const url = trimUrl(match[6]!);
      consumed = url;
      node = (
        <a
          key={key}
          href={url.startsWith("www.") ? `https://${url}` : url}
          target="_blank"
          rel="noopener noreferrer"
          className={linkClassName}
        >
          {url}
        </a>
      );
    }

    if (match.index > last) out.push(text.slice(last, match.index));
    out.push(node);
    last = match.index + consumed.length;
    pattern.lastIndex = last;
  }

  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Drops trailing punctuation that's almost always prose, not part of the URL. */
function trimUrl(url: string): string {
  let result = url.replace(/[.,!?:;'"*_~]+$/, "");
  while (result.endsWith(")") && count(result, "(") < count(result, ")")) {
    result = result.slice(0, -1).replace(/[.,!?:;'"]+$/, "");
  }
  return result;
}

function count(text: string, char: string): number {
  return text.split(char).length - 1;
}

/** Message text with formatting markers removed, for one-line previews. */
export function plainText(text: string): string {
  return text
    .replace(/```(?:[\w+-]*\n)?([\s\S]*?)```/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\*\*([\s\S]+?)\*\*/g, "$1")
    .replace(/~~([\s\S]+?)~~/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}
