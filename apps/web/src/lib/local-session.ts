/**
 * Small per-user persistence in localStorage for things that should survive
 * a reload (drafts, unsent messages). Keys are scoped by user id and wiped on
 * sign-out, so a shared device doesn't leak one account's text to the next.
 */

const PREFIX = "relayx:session:";

function storageKey(userId: string, name: string): string {
  return `${PREFIX}${userId}:${name}`;
}

export function loadSession<T>(userId: string, name: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(storageKey(userId, name));
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveSession(userId: string, name: string, value: unknown): void {
  try {
    localStorage.setItem(storageKey(userId, name), JSON.stringify(value));
  } catch {
    /* storage full or unavailable: keep working in memory */
  }
}

/** Removes every user's persisted session data (on sign-out). */
export function clearSessions(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    /* storage unavailable */
  }
}
