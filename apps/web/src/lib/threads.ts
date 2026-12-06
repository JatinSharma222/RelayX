/**
 * Reply threads, derived from `replyTo` on the loaded history: a message that
 * replies to a reply joins the original message's thread, so each thread has
 * one root.
 */

type Threadable = { key: string; senderId: string; createdAt: string; replyTo?: { id: string } | null };

export type ThreadSummary = { count: number; lastAt: string; senderIds: string[] };

/**
 * `rootOf`: message key → the root of its thread (replies only).
 * `replies`: root key → its replies, oldest first.
 */
export function buildThreadIndex<T extends Threadable>(messages: T[]): { rootOf: Map<string, string>; replies: Map<string, T[]> } {
  const rootOf = new Map<string, string>();
  const replies = new Map<string, T[]>();

  for (const message of messages) {
    const parent = message.replyTo?.id;
    if (!parent) continue;
    const root = rootOf.get(parent) ?? parent;
    rootOf.set(message.key, root);
    const list = replies.get(root);
    if (list) list.push(message);
    else replies.set(root, [message]);
  }

  return { rootOf, replies };
}

export function summarize(replies: Threadable[] | undefined): ThreadSummary | undefined {
  if (!replies?.length) return undefined;
  const senderIds: string[] = [];
  for (const reply of replies) if (!senderIds.includes(reply.senderId)) senderIds.push(reply.senderId);
  return { count: replies.length, lastAt: replies[replies.length - 1]!.createdAt, senderIds };
}
