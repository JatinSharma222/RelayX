/** `@username` (usernames are lowercase letters, digits and underscores). */
export const MENTION_PATTERN = /(?<![\w@])@([a-z0-9_]{3,32})\b/g;

/** Whether `text` mentions `username`. */
export function mentions(text: string, username: string): boolean {
  for (const match of text.matchAll(MENTION_PATTERN)) {
    if (match[1] === username) return true;
  }
  return false;
}
