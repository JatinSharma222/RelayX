import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";

import { api, type ConversationSummary, type MessagePage, type WireMessage } from "./api";

export const conversationsKey = ["conversations"] as const;
export const messagesKey = (conversationId: string) => ["messages", conversationId] as const;

export type MessagesData = InfiniteData<MessagePage, string | undefined>;

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

/** Most recent activity first (the server doesn't bump updatedAt on new messages). */
function byRecentActivity(a: ConversationSummary, b: ConversationSummary): number {
  const at = a.lastMessage?.createdAt ?? a.createdAt;
  const bt = b.lastMessage?.createdAt ?? b.createdAt;
  return new Date(bt).getTime() - new Date(at).getTime();
}

export function useConversations() {
  return useQuery({
    queryKey: conversationsKey,
    queryFn: api.conversations,
    select: (conversations) => [...conversations].sort(byRecentActivity),
  });
}

export function useConversation(conversationId: string | undefined) {
  const query = useConversations();
  return {
    ...query,
    conversation: conversationId ? query.data?.find((c) => c.id === conversationId) : undefined,
  };
}

/**
 * Message history, newest page first. `pages[0]` is the latest page and new
 * live messages are appended to it; older pages load via `fetchNextPage`.
 */
export function useMessages(conversationId: string) {
  return useInfiniteQuery({
    queryKey: messagesKey(conversationId),
    queryFn: ({ pageParam }) => api.messages(conversationId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined),
    staleTime: Infinity, // kept fresh by the realtime layer
  });
}

// ---------------------------------------------------------------------------
// Cache writers (used by the realtime layer)
// ---------------------------------------------------------------------------

/** Adds a message to its conversation's cache and updates the list preview. */
export function insertMessage(queryClient: QueryClient, message: WireMessage): void {
  const conversationId = message.conversationId;
  if (!conversationId) return;

  queryClient.setQueryData<MessagesData>(messagesKey(conversationId), (data) => {
    if (!data || data.pages.length === 0) return data;
    const exists = data.pages.some((page) => page.messages.some((m) => m.id === message.id));
    if (exists) return data;

    const [latest, ...older] = data.pages;
    return {
      ...data,
      pages: [{ ...latest!, messages: [...latest!.messages, message] }, ...older],
    };
  });

  const conversations = queryClient.getQueryData<ConversationSummary[]>(conversationsKey);

  if (!conversations?.some((c) => c.id === conversationId)) {
    // A conversation we don't know about yet (someone just messaged us).
    void queryClient.invalidateQueries({ queryKey: conversationsKey });
    return;
  }

  queryClient.setQueryData<ConversationSummary[]>(conversationsKey, (list) =>
    list?.map((c) => {
      if (c.id !== conversationId) return c;
      const current = c.lastMessage?.createdAt;
      if (current && new Date(current) > new Date(message.createdAt)) return c;
      return {
        ...c,
        lastMessage: {
          content: message.content,
          senderId: message.senderId,
          createdAt: message.createdAt,
        },
      };
    })
  );
}
