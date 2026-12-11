import type { ThreadSummary } from "@repo/shared";

type Reply = { senderId: string; createdAt: string; threadRootId?: string | null; delivery: string };

/** Loaded replies (yours being sent included) by the id of their thread's first message, oldest first. */
export function groupReplies<T extends Reply>(messages: T[]): Map<string, T[]> {
  const byRoot = new Map<string, T[]>();
  for (const message of messages) {
    if (!message.threadRootId) continue;
    const replies = byRoot.get(message.threadRootId);
    if (replies) replies.push(message);
    else byRoot.set(message.threadRootId, [message]);
  }
  return byRoot;
}

/**
 * What to show under a thread's first message: the server's summary, which
 * counts replies that aren't loaded, plus what it doesn't know about yet —
 * replies still being sent, or acknowledged a moment before its update arrives.
 */
export function withLoadedReplies(
  summary: ThreadSummary | null | undefined,
  loaded: Reply[] = []
): ThreadSummary | undefined {
  const delivered = loaded.filter((reply) => reply.delivery === "delivered").length;
  const count = Math.max(summary?.count ?? 0, delivered) + (loaded.length - delivered);
  if (count === 0) return undefined;

  const newest = loaded[loaded.length - 1]?.createdAt;
  return {
    count,
    lastAt: newest && (!summary || newest > summary.lastAt) ? newest : summary!.lastAt,
    senderIds: [...new Set([...(summary?.senderIds ?? []), ...loaded.map((reply) => reply.senderId)])],
  };
}
