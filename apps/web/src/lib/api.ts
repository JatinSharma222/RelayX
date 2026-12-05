import type { Message, PublicUser } from "@repo/shared";

// ---------------------------------------------------------------------------
// Wire types (dates arrive as ISO strings over JSON)
// ---------------------------------------------------------------------------

type Serialized<T> = {
  [K in keyof T]: T[K] extends Date
    ? string
    : T[K] extends Date | null | undefined
      ? string | Exclude<T[K], Date>
      : T[K];
};

export type WireMessage = Serialized<Message> & { clientTempId?: string };

export type Me = PublicUser & {
  email: string;
  bio: string | null;
  createdAt: string;
};

export type ConversationSummary = {
  id: string;
  createdAt: string;
  updatedAt: string;
  participant: PublicUser & { bio: string | null };
  lastMessage: { content: string; senderId: string; createdAt: string } | null;
};

export type MessagePage = {
  roomId: string;
  roomType: "CONVERSATION" | "CHANNEL";
  messages: WireMessage[];
  hasMore: boolean;
  nextCursor: string | null;
};

// ---------------------------------------------------------------------------
// Errors & session events
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly fieldErrors: Record<string, string> = {}
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type SessionListener = () => void;
const sessionExpiredListeners = new Set<SessionListener>();

/** Subscribe to "the server rejected our session" (401 on an authenticated call). */
export function onSessionExpired(listener: SessionListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => sessionExpiredListeners.delete(listener);
}

// Calls where a 401 is an expected answer rather than an expired session.
const SESSION_PROBE_PATHS = new Set(["/api/auth/login", "/api/auth/me"]);

// ---------------------------------------------------------------------------
// Request helper
// ---------------------------------------------------------------------------

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {}
): Promise<T> {
  let response: Response;

  try {
    response = await fetch(path, {
      method: init.method ?? "GET",
      credentials: "same-origin",
      headers: init.body === undefined ? undefined : { "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "Can't reach RelayX. Check your connection and try again.");
  }

  const payload = (await response.json().catch(() => null)) as
    | { success?: boolean; message?: string; errors?: { field: string; message: string }[] }
    | null;

  if (!response.ok) {
    if (response.status === 401 && !SESSION_PROBE_PATHS.has(path)) {
      sessionExpiredListeners.forEach((listener) => listener());
    }

    const fieldErrors: Record<string, string> = {};
    for (const issue of payload?.errors ?? []) {
      if (issue.field && !fieldErrors[issue.field]) fieldErrors[issue.field] = issue.message;
    }

    throw new ApiError(
      response.status,
      payload?.message ?? (response.status >= 500 ? "Something went wrong on our side." : "Request failed."),
      fieldErrors
    );
  }

  return payload as T;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

export const api = {
  me: () => request<{ user: Me }>("/api/auth/me").then((r) => r.user),

  login: (body: { emailOrUsername: string; password: string }) =>
    request<{ user: Me }>("/api/auth/login", { method: "POST", body }).then((r) => r.user),

  signup: (body: { username: string; email: string; password: string; displayName?: string }) =>
    request<{ user: Me }>("/api/auth/signup", { method: "POST", body }).then((r) => r.user),

  logout: () => request<unknown>("/api/auth/logout", { method: "POST" }),

  updateProfile: (body: { displayName?: string; bio?: string | null; avatarUrl?: string | null }) =>
    request<{ user: Me }>("/api/users/me", { method: "PATCH", body }).then((r) => r.user),

  searchUsers: (query: string, signal?: AbortSignal) =>
    request<{ data: PublicUser[] }>(`/api/users?query=${encodeURIComponent(query)}`, { signal }).then(
      (r) => r.data
    ),

  conversations: () =>
    request<{ data: ConversationSummary[] }>("/api/conversations").then((r) => r.data),

  createConversation: (targetUserId: string) =>
    request<{ conversation: { id: string } }>("/api/conversations", {
      method: "POST",
      body: { targetUserId },
    }).then((r) => r.conversation),

  messages: (conversationId: string, before?: string) => {
    const params = new URLSearchParams({ limit: "50" });
    if (before) params.set("before", before);
    return request<{ data: MessagePage }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/messages?${params}`
    ).then((r) => r.data);
  },
};
