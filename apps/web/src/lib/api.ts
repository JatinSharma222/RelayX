import type { ChangePasswordInput, Message, PublicUser, ServerRole, ThreadSummary } from "@repo/shared";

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

/** Somewhere you're signed in. */
export type DeviceSession = {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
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
  /** Older messages exist; continue before `nextCursor`. */
  hasMore: boolean;
  nextCursor: string | null;
  /** Newer messages exist (you jumped into the past); continue after `newerCursor`. */
  hasNewer: boolean;
  newerCursor: string | null;
};

/** Which page of a room's history to load; none for the latest messages. */
export type HistoryCursor = { before: string } | { after: string } | { around: string };

/** A page of a thread's replies. `root` is null if the first message was deleted. */
export type ThreadPage = MessagePage & { root: WireMessage | null };

export type ServerSummary = {
  id: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  ownerId: string;
  role: ServerRole;
  joinedAt: string;
};

export type Channel = {
  id: string;
  serverId: string;
  name: string;
  topic: string | null;
  type: "TEXT" | "VOICE";
  position: number;
  createdAt: string;
  updatedAt: string;
};

export type ServerDetail = Omit<ServerSummary, "joinedAt"> & {
  /** Only visible to owners and admins. */
  inviteCode: string | null;
  memberCount: number;
  createdAt: string;
  channels: Channel[];
};

export type ServerMember = PublicUser & {
  role: ServerRole;
  nickname: string | null;
  joinedAt: string;
};

export type RoomReadSummary = {
  roomType: "CONVERSATION" | "CHANNEL";
  roomId: string;
  unreadCount: number;
  mentionCount: number;
  lastReadMessageId: string | null;
  lastReadAt: string | null;
  pinnedAt: string | null;
  muted: boolean;
  serverId?: string;
  peerLastReadMessageId?: string | null;
  peerLastReadAt?: string | null;
};

export type PinnedMessage = WireMessage & { pinnedBy: string | null; pinnedAt: string };

/** Where a message listed outside its room is from. */
export type RoomRef =
  | { type: "CHANNEL"; id: string; name: string; serverId: string; serverName: string }
  | { type: "CONVERSATION"; id: string };

export type MentionItem = {
  message: { id: string; content: string; createdAt: string; senderId: string; threadRootId: string | null };
  sender: PublicUser;
  room: RoomRef;
};

export type MentionsPage = { items: MentionItem[]; nextCursor: string | null };

export type SearchItem = {
  message: { id: string; content: string; createdAt: string; threadRootId: string | null };
  sender: PublicUser;
  room: RoomRef;
};

export type SearchPage = { items: SearchItem[]; nextCursor: string | null };

export type ThreadMessage = { id: string; content: string; createdAt: string; sender: PublicUser };

export type ThreadItem = {
  room: RoomRef;
  root: ThreadMessage;
  thread: ThreadSummary;
  /** The newest couple of replies, oldest first. */
  latestReplies: ThreadMessage[];
};

export type ThreadsPage = { items: ThreadItem[]; nextCursor: string | null };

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

  changePassword: (body: ChangePasswordInput) =>
    request<unknown>("/api/auth/password", { method: "POST", body }),

  devices: () => request<{ data: DeviceSession[] }>("/api/auth/sessions").then((r) => r.data),

  signOutDevice: (sessionId: string) =>
    request<unknown>(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }),

  signOutOtherDevices: () => request<unknown>("/api/auth/sessions", { method: "DELETE" }),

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

  pins: (roomType: "CONVERSATION" | "CHANNEL", roomId: string) =>
    request<{ data: PinnedMessage[] }>(`/api/rooms/${roomType}/${encodeURIComponent(roomId)}/pins`).then(
      (r) => r.data
    ),

  mentions: (before?: string) =>
    request<{ data: MentionsPage }>(
      `/api/mentions${before ? `?before=${encodeURIComponent(before)}` : ""}`
    ).then((r) => r.data),

  search: (query: string, before?: string, signal?: AbortSignal) => {
    const params = new URLSearchParams({ q: query });
    if (before) params.set("before", before);
    return request<{ data: SearchPage }>(`/api/search?${params}`, { signal }).then((r) => r.data);
  },

  threads: (before?: string) =>
    request<{ data: ThreadsPage }>(`/api/threads${before ? `?before=${encodeURIComponent(before)}` : ""}`).then(
      (r) => r.data
    ),

  thread: (roomType: "CONVERSATION" | "CHANNEL", roomId: string, rootId: string, before?: string) =>
    request<{ data: ThreadPage }>(
      `/api/rooms/${roomType}/${encodeURIComponent(roomId)}/threads/${encodeURIComponent(rootId)}${
        before ? `?before=${encodeURIComponent(before)}` : ""
      }`
    ).then((r) => r.data),

  reads: () => request<{ data: RoomReadSummary[] }>("/api/reads").then((r) => r.data),

  setRoomPrefs: (roomType: "CONVERSATION" | "CHANNEL", roomId: string, body: { pinned?: boolean; muted?: boolean }) =>
    request<{ data: { pinnedAt: string | null; muted: boolean } }>(
      `/api/rooms/${roomType}/${encodeURIComponent(roomId)}/prefs`,
      { method: "PATCH", body }
    ).then((r) => r.data),

  servers: () => request<{ data: ServerSummary[] }>("/api/servers").then((r) => r.data),

  server: (serverId: string) =>
    request<{ data: ServerDetail }>(`/api/servers/${encodeURIComponent(serverId)}`).then((r) => r.data),

  createServer: (body: { name: string; description?: string }) =>
    request<{ data: ServerDetail }>("/api/servers", { method: "POST", body }).then((r) => r.data),

  joinServer: (inviteCode: string) =>
    request<{ data: { server: { id: string; name: string }; joined: boolean } }>("/api/servers/join", {
      method: "POST",
      body: { inviteCode },
    }).then((r) => r.data),

  leaveServer: (serverId: string) =>
    request<unknown>(`/api/servers/${encodeURIComponent(serverId)}/leave`, { method: "POST" }),

  deleteServer: (serverId: string) =>
    request<unknown>(`/api/servers/${encodeURIComponent(serverId)}`, { method: "DELETE" }),

  deleteChannel: (serverId: string, channelId: string) =>
    request<unknown>(
      `/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}`,
      { method: "DELETE" }
    ),

  updateChannel: (serverId: string, channelId: string, body: { name?: string; topic?: string }) =>
    request<{ data: Channel }>(
      `/api/servers/${encodeURIComponent(serverId)}/channels/${encodeURIComponent(channelId)}`,
      { method: "PATCH", body }
    ).then((r) => r.data),

  resetInvite: (serverId: string) =>
    request<{ data: { inviteCode: string } }>(`/api/servers/${encodeURIComponent(serverId)}/invite/reset`, {
      method: "POST",
    }).then((r) => r.data),

  kickMember: (serverId: string, userId: string, resetInvite: boolean) =>
    request<unknown>(
      `/api/servers/${encodeURIComponent(serverId)}/members/${encodeURIComponent(userId)}?resetInvite=${resetInvite}`,
      { method: "DELETE" }
    ),

  updateMember: (serverId: string, userId: string, role: "ADMIN" | "MEMBER") =>
    request<unknown>(`/api/servers/${encodeURIComponent(serverId)}/members/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: { role },
    }),

  transferOwnership: (serverId: string, userId: string) =>
    request<unknown>(`/api/servers/${encodeURIComponent(serverId)}/transfer`, { method: "POST", body: { userId } }),

  members: (serverId: string) =>
    request<{ data: ServerMember[] }>(`/api/servers/${encodeURIComponent(serverId)}/members`).then(
      (r) => r.data
    ),

  createChannel: (serverId: string, body: { name: string; topic?: string }) =>
    request<{ data: Channel }>(`/api/servers/${encodeURIComponent(serverId)}/channels`, {
      method: "POST",
      body,
    }).then((r) => r.data),

  messages: (roomType: "CONVERSATION" | "CHANNEL", roomId: string, cursor?: HistoryCursor) => {
    const rooms = roomType === "CHANNEL" ? "channels" : "conversations";
    const params = new URLSearchParams({ limit: "50", ...cursor });
    return request<{ data: MessagePage }>(`/api/${rooms}/${encodeURIComponent(roomId)}/messages?${params}`).then(
      (r) => r.data
    );
  },
};
