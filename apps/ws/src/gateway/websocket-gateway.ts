import {
  WebSocketServer,
  WebSocket,
  type RawData,
} from "ws";
import type { IncomingMessage } from "node:http";

import { checkActiveSessions } from "@repo/database";
import {
  can,
  CloseCodes,
  createMissedEventsNotice,
  ClientWsEventSchema,
  type UserId,
  type ServerWsEvent,
  type ClientWsEvent,
  type PublicUser,
  type RoomType,
  type RedisRoomEvent,
  type ThreadSummary,
  RedisRoomEventSchema,
  ROOM_EVENTS_CHANNEL,
} from "@repo/shared";

import {
  AddressCounter,
  FloodGuard,
  frameBytes,
  MAX_BUFFERED_BYTES,
  MAX_CONNECTIONS,
  MAX_FRAME_BYTES,
} from "../managers/connection-guard";
import { ConnectionManager } from "../managers/connection-manager";
import { RoomManager, type RoomKey } from "../managers/room-manager";
import { AuthAdapter, readToken, type Session } from "../auth/auth-adapter";
import { MessageService } from "../services/message-service";
import { ReadStateService } from "../services/read-state-service";
import { RoomAuthorizationService } from "../services/room-authorization-service";
import { PRESENCE_LEASE_MS, PresenceManager } from "../managers/presence-manager";
import { RateLimiter } from "../managers/rate-limit-manager";
import { TypingManager } from "../managers/typing-manager";
import { publisher, subscriber } from "../lib/redis";
import {
  authAttempts,
  connectionsClosed,
  connectionsDropped,
  connectionsOpened,
  deliveryLag,
  errorsSent,
  eventDuration,
  eventsReceived,
  fanoutRecipients,
  heartbeatTerminations,
  logger,
  messagePersistDuration,
  messagesDelivered,
  messagesPersisted,
  rateLimited,
  redisEventsInvalid,
  redisEventsReceived,
  redisPublishDuration,
  redisPublishFailures,
  registerGatewayGauges,
  resyncs,
} from "../observability";

/**
 * Load-test knob: scales every rate and connection limit (e.g. 100 for stress tests).
 * Defaults to 1 — the production limits.
 */
const RATE_LIMIT_MULTIPLIER = Math.max(1, Number(process.env.WS_RATE_LIMIT_MULTIPLIER ?? 1) || 1);

/**
 * How often open connections are checked against the database. Signing out is
 * announced and takes effect at once; this catches expiry and missed events.
 */
const SESSION_CHECK_MS = Math.max(100, Number(process.env.WS_SESSION_CHECK_MS) || 60_000);

/** Users whose rooms are re-read at the same time when catching up. */
const CATCH_UP_BATCH = 20;

/** Events about a server itself, rather than something said in one of its rooms. */
type RedisServerChange = Extract<RedisRoomEvent, { serverId: string }>;

/**
 * The client's address. In production Caddy is the only way in; it adds the
 * real one to X-Forwarded-For, so only the last entry can be trusted.
 */
function clientAddress(req: IncomingMessage): string {
  const forwarded = process.env.NODE_ENV === "production" ? req.headers["x-forwarded-for"] : undefined;
  return String(forwarded ?? "").split(",").pop()?.trim() || req.socket.remoteAddress || "unknown";
}

export class WebSocketGateway {
  private wss!: WebSocketServer;

  private connectionManager: ConnectionManager;
  private roomManager: RoomManager;
  private authAdapter: AuthAdapter;

  // Bumped whenever the API reports a membership or channel change; see readMembership().
  private membershipVersion = 0;

  // Set while catching up; `catchUpAgain` if more was missed meanwhile.
  private catchingUp = false;
  private catchUpAgain = false;

  private noticeMissedEvent = createMissedEventsNotice(() => this.publishRedisEvent({ type: "EVENTS_MISSED" }));

  // Associates each authenticated socket with its user
  private authenticatedSockets = new Map<WebSocket, PublicUser>();

  // Who each accepted connection request is from, until its socket opens.
  private admitted = new WeakMap<IncomingMessage, Session>();

  // The session each socket was opened with, to close it when that ends.
  private socketSessions = new Map<WebSocket, string>();
  private sessionCheckInterval!: ReturnType<typeof setInterval>;

  private addresses = new AddressCounter();
  private floodGuard = new FloodGuard(RATE_LIMIT_MULTIPLIER);

  private messageService: MessageService;
  private readStateService: ReadStateService;

  private roomAuthorizationService: RoomAuthorizationService;
  private presenceManager: PresenceManager;
  private aliveSockets = new Map<WebSocket, boolean>();
  private heartbeatInterval!: ReturnType<typeof setInterval>;
  private shutdownPromise: Promise<void> | null = null;
  private isShuttingDown: boolean = false;
  private rateLimiter: RateLimiter;

  private rateLimits = {
    MESSAGE_SEND: { limit: 10 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
    HISTORY_REQUEST: { limit: 5 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
    ROOM_JOIN: { limit: 10 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
    TYPING_UPDATE: { limit: 20 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
    PRESENCE_SET: { limit: 5 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
    ROOM_READ: { limit: 30 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
    ROOM_UNREAD: { limit: 10 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
    MESSAGE_EDIT: { limit: 10 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
    MESSAGE_DELETE: { limit: 10 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
    REACTION_SET: { limit: 20 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
    PIN_SET: { limit: 10 * RATE_LIMIT_MULTIPLIER, windowMs: 10_000 },
  } as const;

  private typingManager: TypingManager;

  private typingCleanupInterval!: ReturnType<typeof setInterval>;

  private presenceInterval!: ReturnType<typeof setInterval>;
  private maintainingPresence = false;

  constructor() {

    this.connectionManager = new ConnectionManager();
    this.roomManager = new RoomManager();
    this.authAdapter = new AuthAdapter();
    this.messageService = new MessageService();
    this.readStateService = new ReadStateService();
    this.roomAuthorizationService = new RoomAuthorizationService();
    this.presenceManager = new PresenceManager();
    this.rateLimiter = new RateLimiter();
    this.typingManager = new TypingManager();

  }

  private async initialize(port: number): Promise<void> {

    await this.initializeRedisSubscriber();
    await this.presenceManager.start();

    this.wss = new WebSocketServer({
      port,
      maxPayload: MAX_FRAME_BYTES,
      // Decided before the WebSocket exists, so strangers can't send us anything.
      verifyClient: ({ req }, done) => {
        void this.admit(req).then((status) => (status === 200 ? done(true) : done(false, status)));
      },
    });

    registerGatewayGauges(() => {
      let outboundBufferedBytes = 0;
      for (const client of this.wss.clients) outboundBufferedBytes += client.bufferedAmount;
      return {
        connections: this.wss.clients.size,
        authenticatedConnections: this.authenticatedSockets.size,
        onlineUsers: this.connectionManager.userCount,
        activeRooms: this.roomManager.roomCount,
        outboundBufferedBytes,
      };
    });

    this.wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
      connectionsOpened.inc();

      const session = this.admitted.get(req);
      if (!session) {
        ws.terminate();
        return;
      }
      this.admitted.delete(req);

      const address = clientAddress(req);
      this.addresses.add(address);
      this.aliveSockets.set(ws, true);

      ws.on("pong", () => {
        this.aliveSockets.set(ws, true);
      });

      ws.on("message", (data: RawData) => {
        void this.handleMessage(ws, data);
      });

      ws.on("close", () => {
        connectionsClosed.inc();
        this.addresses.remove(address);
        this.handleDisconnect(ws);
      });

      ws.on("error", (error) => {
        logger.warn({ err: error }, "socket error");
      });

      this.handleConnection(ws, session);
    });

    this.heartbeatInterval = setInterval(() => {
      this.heartbeat();
    }, 30000);

    this.typingCleanupInterval = setInterval(() => {
      this.handleExpiredTypingSessions();
    }, 1000);

    this.presenceInterval = setInterval(() => {
      void this.maintainPresence();
    }, PRESENCE_LEASE_MS / 3);

    this.sessionCheckInterval = setInterval(() => {
      void this.closeDeadSessions();
    }, SESSION_CHECK_MS);

    logger.info(
      { port, rateLimitMultiplier: RATE_LIMIT_MULTIPLIER },
      RATE_LIMIT_MULTIPLIER === 1
        ? "WebSocket gateway listening"
        : `WebSocket gateway listening (rate limits ×${RATE_LIMIT_MULTIPLIER} — load-test mode)`
    );
  }

  public static async create(port: number): Promise<WebSocketGateway> {
    const gateway = new WebSocketGateway();

    await gateway.initialize(port);

    return gateway;
  }

  private send(ws: WebSocket, event: ServerWsEvent): void {
    if (ws.readyState !== WebSocket.OPEN) return;

    if (event.type === "ERROR") errorsSent.inc({ code: event.payload.code });

    ws.send(JSON.stringify(event));

    // It isn't reading as fast as we send. It can reconnect and catch up from
    // history; what piles up here would cost everyone else the memory.
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      connectionsDropped.inc({ reason: "too_slow" });
      logger.warn({ userId: this.authenticatedSockets.get(ws)?.id }, "dropped a connection that fell behind");
      ws.terminate();
    }
  }

  /** Closes a misbehaving connection. Anything it sends meanwhile is ignored. */
  private drop(ws: WebSocket, reason: "too_big" | "flood"): void {
    connectionsDropped.inc({ reason });
    logger.warn({ userId: this.authenticatedSockets.get(ws)?.id, reason }, "dropped a misbehaving connection");
    if (reason === "too_big") ws.close(1009, "Message too big");
    else ws.close(1008, "Too many messages");
    // Don't wait for a client that won't finish closing.
    setTimeout(() => ws.terminate(), 1_000);
  }

  /** Answers a frame that isn't a valid event; drops the connection if it keeps sending them. */
  private rejectFrame(ws: WebSocket, message: string): void {
    if (!this.floodGuard.allowInvalid(ws)) {
      this.drop(ws, "flood");
      return;
    }
    this.send(ws, { type: "ERROR", payload: { code: "BAD_REQUEST", message } });
  }

  private async handleMessage(
    ws: WebSocket,
    data: RawData
  ): Promise<void> {

    if (this.isShuttingDown) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "INTERNAL_ERROR",
          message: "Server is shutting down",
        },
      });
      return;
    }

    if (ws.readyState !== WebSocket.OPEN) return; // already being dropped
    if (frameBytes(data) > MAX_FRAME_BYTES) return this.drop(ws, "too_big");
    if (!this.floodGuard.allowFrame(ws)) return this.drop(ws, "flood");

    let parsed: unknown;
    try {
      parsed = JSON.parse(data.toString());
    } catch {
      return this.rejectFrame(ws, "Invalid event format");
    }

    const result = ClientWsEventSchema.safeParse(parsed);
    if (!result.success) {
      return this.rejectFrame(
        ws,
        result.error.issues
          .slice(0, 5)
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; ")
      );
    }

    try {
      const event = result.data;

      eventsReceived.inc({ type: event.type });
      const stopTimer = eventDuration.startTimer({ type: event.type });
      try {
        await this.dispatch(ws, event);
      } finally {
        stopTimer();
      }
    } catch (error) {
      logger.error({ err: error }, "failed to handle client event");

      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "INTERNAL_ERROR",
          message: "Failed to process event",
        },
      });
    }
  }

  private async dispatch(ws: WebSocket, event: ClientWsEvent): Promise<void> {
    if (!this.authenticatedSockets.has(ws)) return; // disconnected meanwhile

    if (event.type === "ROOM_JOIN") {
      await this.handleRoomJoin(
        ws,
        event.payload.roomId,
        event.payload.roomType
      );
      return;
    }

    if (event.type === "ROOM_LEAVE") {
      this.handleRoomLeave(
        ws,
        event.payload.roomId,
        event.payload.roomType
      );
      return;
    }

    if (event.type === "MESSAGE_SEND") {
      await this.handleMessageSend(ws, event);
      return;
    }

    if (event.type === "HISTORY_REQUEST") {
      await this.handleHistoryRequest(ws, event);
      return;
    }

    if (event.type === "TYPING_UPDATE") {
      await this.handleTypingUpdate(ws, event);
      return;
    }

    if (event.type === "PRESENCE_SET") {
      await this.handlePresenceSet(ws, event);
      return;
    }

    if (event.type === "ROOM_READ") {
      await this.handleRoomRead(ws, event);
      return;
    }

    if (event.type === "ROOM_UNREAD") {
      await this.handleRoomUnread(ws, event);
      return;
    }

    if (event.type === "MESSAGE_EDIT" || event.type === "MESSAGE_DELETE") {
      await this.handleMessageMutation(ws, event);
      return;
    }

    if (event.type === "REACTION_SET") {
      await this.handleReactionSet(ws, event);
      return;
    }

    if (event.type === "PIN_SET") {
      await this.handlePinSet(ws, event);
      return;
    }
  }

  /** Decides whether a connection request may become a WebSocket, as an HTTP status. */
  private async admit(req: IncomingMessage): Promise<number> {
    if (this.isShuttingDown) return 503;

    const limit = (max: number) => max * RATE_LIMIT_MULTIPLIER;
    if (this.addresses.count(clientAddress(req)) >= limit(MAX_CONNECTIONS.perAddress)) {
      authAttempts.inc({ result: "limited" });
      return 429;
    }

    const token = readToken(req.headers);
    let session: Session | null = null;
    try {
      if (token) session = await this.authAdapter.authenticate(token);
    } catch (error) {
      logger.error({ err: error }, "could not check who is connecting");
      authAttempts.inc({ result: "error" });
      return 503;
    }

    if (!session) {
      authAttempts.inc({ result: "failure" });
      return 401;
    }
    if (this.connectionManager.getConnections(session.user.id).size >= limit(MAX_CONNECTIONS.perUser)) {
      authAttempts.inc({ result: "limited" });
      return 429;
    }

    authAttempts.inc({ result: "success" });
    this.admitted.set(req, session);
    return 200;
  }

  private handleConnection(ws: WebSocket, { id: sessionId, user }: Session): void {
    const userId: UserId = user.id;

    const wasOnline = this.connectionManager.isOnline(userId);

    this.authenticatedSockets.set(ws, user);
    this.socketSessions.set(ws, sessionId);
    this.connectionManager.addConnection(userId, ws);

    if (!wasOnline) {
      this.presenceManager
        .connect(userId)
        .then((cameOnline) => {
          // Already online through another gateway otherwise.
          if (cameOnline) this.broadcastPresence(userId);
        })
        .catch((error) => {
          logger.error({ err: error, userId }, "failed to record the user as online");
        });
    }

    this.send(ws, {
      type: "AUTH_SUCCESS",
      payload: { user },
    });

    logger.debug({ userId, username: user.username }, "connected");

    this.syncRooms(userId, [ws]).catch((error) => {
      // It would look connected but never receive anything.
      logger.error({ err: error, userId }, "failed to subscribe socket to rooms");
      ws.close(1011, "Please reconnect");
    });
  }

  /**
   * Runs a room-access query, again if memberships or channels changed while it was in flight.
   * The API publishes after it commits, so a result read across a change may be
   * stale; acting on it could put a socket back in a room it was just removed
   * from. Callers must act on the result right away, without another await.
   */
  private async readMembership<T>(query: () => Promise<T>): Promise<T> {
    for (;;) {
      const version = this.membershipVersion;
      const result = await query();
      if (version === this.membershipVersion) return result;
    }
  }

  // Put the user's sockets in exactly the rooms they belong to (every DM, server
  // and channel), then send the presence of their DM partners and co-members.
  private async syncRooms(userId: UserId, sockets: Iterable<WebSocket>): Promise<void> {
    const { userConversations, serverRooms, serverPeerIds } = await this.readMembership(async () => {
      const [userConversations, serverRooms, serverPeerIds] = await Promise.all([
        this.roomAuthorizationService.getUserConversations(userId),
        this.roomAuthorizationService.getUserServerRooms(userId),
        this.roomAuthorizationService.getServerPeerIds(userId),
      ]);
      return { userConversations, serverRooms, serverPeerIds };
    });

    const openSockets = [...sockets].filter((socket) => socket.readyState === WebSocket.OPEN);
    if (openSockets.length === 0) return;

    const allowed = new Set<RoomKey>([
      ...userConversations.map(({ conversationId }): RoomKey => `conversation:${conversationId}`),
      ...serverRooms.serverIds.map((serverId): RoomKey => `server:${serverId}`),
      ...serverRooms.channelIds.map((channelId): RoomKey => `channel:${channelId}`),
    ]);

    for (const socket of openSockets) {
      for (const room of [...this.roomManager.getSocketRooms(socket)]) {
        // DMs can't be left, and one created since the query may be missing here.
        if (!allowed.has(room) && !room.startsWith("conversation:")) {
          this.roomManager.leaveRoom(room, socket);
        }
      }
      for (const room of allowed) this.roomManager.joinRoom(room, socket);
    }

    const peerIds = new Set<UserId>(serverPeerIds);
    for (const { peerId } of userConversations) peerIds.add(peerId);

    // Read after joining the server rooms, so no change slips in between.
    try {
      const snapshot: ServerWsEvent = {
        type: "PRESENCE_SNAPSHOT",
        payload: { presences: await this.presenceManager.getPresences(peerIds) },
      };
      for (const socket of openSockets) this.send(socket, snapshot);
    } catch (error) {
      logger.error({ err: error, userId }, "failed to read presence");
    }
  }

  private handleDisconnect(ws: WebSocket): void {
    this.aliveSockets.delete(ws);

    const user = this.authenticatedSockets.get(ws);

    if (!user) return;

    this.connectionManager.removeConnection(user.id, ws);

    // While shutting down, users stay online until they reconnect elsewhere or
    // the lease runs out (see PresenceManager.release).
    if (!this.connectionManager.isOnline(user.id) && !this.isShuttingDown) {
      for (const session of this.typingManager.stopAllTyping(user.id)) {
        this.publishTyping(session, false);
      }

      this.presenceManager
        .disconnect(user.id)
        .then((wentOffline) => {
          // Still online through another gateway otherwise.
          if (wentOffline) this.broadcastPresence(user.id);
        })
        .catch((error) => {
          logger.error({ err: error, userId: user.id }, "failed to record the user as offline");
        });
    }

    this.roomManager.removeSocketFromAllRooms(ws);

    this.authenticatedSockets.delete(ws);
    this.socketSessions.delete(ws);

    logger.debug({ userId: user.id, username: user.username }, "disconnected");
  }


  private async handleRoomJoin(
    ws: WebSocket,
    roomId: string,
    roomType: RoomType
  ): Promise<void> {

    const user = this.authenticatedSockets.get(ws);

    if (!user) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "UNAUTHORIZED",
          message: "Authentication required",
        },
      });
      return;
    }

    if (!this.checkRateLimit(user.id, "ROOM_JOIN")) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "RATE_LIMITED",
          message: "Too many room join requests. Please try again later.",
        },
      });

      return;
    }

    if (roomType === "CHANNEL") {
      const hasAccess =
        await this.readMembership(() =>
          this.roomAuthorizationService.canAccessChannel(user.id, roomId)
        );

      if (!hasAccess) {
        this.send(ws, {
          type: "ERROR",
          payload: {
            code: "FORBIDDEN",
            message: "You don't have access to this channel",
          },
        });
        return;
      }
    } else {
      const hasAccess = await this.roomAuthorizationService.canAccessConversation(
        user.id,
        roomId
      );

      if (!hasAccess) {
        this.send(ws, {
          type: "ERROR",
          payload: {
            code: "FORBIDDEN",
            message: "You don't have access to this conversation",
          },
        });
        return;
      }
    }

    const roomKey: RoomKey = roomType === "CHANNEL" ? `channel:${roomId}` : `conversation:${roomId}`;

    const joined = this.roomManager.joinRoom(roomKey, ws);

    if (!joined) return;
  }

  private handleRoomLeave(
    ws: WebSocket,
    roomId: string,
    roomType: RoomType
  ): void {
    const user = this.authenticatedSockets.get(ws);

    if (!user) return;

    const session = this.typingManager.stopTyping(
      user.id,
      roomId,
      roomType
    );

    if (session) this.publishTyping(session, false);

    const roomKey: RoomKey =
      roomType === "CHANNEL"
        ? `channel:${roomId}`
        : `conversation:${roomId}`;

    this.roomManager.leaveRoom(roomKey, ws);
  }

  private async handleMessageSend(
    ws: WebSocket,
    event: Extract<ClientWsEvent, { type: "MESSAGE_SEND" }>
  ): Promise<void> {


    const user = this.authenticatedSockets.get(ws);

    if (!user) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "UNAUTHORIZED",
          message: "Authentication required",
        },
      });
      return;
    }

    if (!this.checkRateLimit(user.id, "MESSAGE_SEND")) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "RATE_LIMITED",
          message: "Too many messages. Please try again later.",
        },
      });

      return;
    }

    let participantIds: UserId[] | undefined;

    if (event.payload.roomType === "CHANNEL") {
      const hasAccess =
        await this.roomAuthorizationService.canAccessChannel(
          user.id,
          event.payload.roomId
        );

      if (!hasAccess) {
        this.send(ws, {
          type: "ERROR",
          payload: {
            code: "FORBIDDEN",
            message: "You don't have access to this channel",
          },
        });
        return;
      }
    } else {
      const participants =
        await this.roomAuthorizationService.getConversationParticipants(
          event.payload.roomId
        );

      if (!participants || !participants.includes(user.id)) {
        this.send(ws, {
          type: "ERROR",
          payload: {
            code: "FORBIDDEN",
            message: "You don't have access to this conversation",
          },
        });
        return;
      }

      participantIds = participants;
    }


    const stopPersistTimer = messagePersistDuration.startTimer();
    const result = await this.messageService.createMessage({
      senderId: user.id,
      roomId: event.payload.roomId,
      roomType: event.payload.roomType,
      clientTempId: event.payload.clientTempId,
      content: event.payload.content,
      replyToId: event.payload.replyToId,
    });
    stopPersistTimer();
    messagesPersisted.inc({
      room_type: event.payload.roomType,
      duplicate: String(result.isDuplicate),
    });

    this.send(ws, {
      type: "MESSAGE_ACK",
      payload: {
        clientTempId: event.payload.clientTempId,
        message: result.message,
        isDuplicate: result.isDuplicate,
      },
    });

    if (result.isDuplicate) {
      return;
    }

    try {
      const { thread } = await this.threadAfter(result.message);

      await this.publishRedisEvent({
        type: "MESSAGE_NEW",
        roomId: event.payload.roomId,
        roomType: event.payload.roomType,
        participantIds,
        payload: {
          message: result.message,
          clientTempId: event.payload.clientTempId,
          ...(thread ? { thread } : {}),
        },
      });
    } catch (error) {
      redisPublishFailures.inc();
      logger.error({ err: error, roomId: event.payload.roomId }, "failed to publish room event to Redis");
    }
  }


  private async handleHistoryRequest(
    ws: WebSocket,
    event: Extract<ClientWsEvent, { type: "HISTORY_REQUEST" }>
  ): Promise<void> {
    const user = this.authenticatedSockets.get(ws);

    if (!user) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "UNAUTHORIZED",
          message: "Authentication required",
        },
      });
      return;
    }

    if (!this.checkRateLimit(user.id, "HISTORY_REQUEST")) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "RATE_LIMITED",
          message: "Too many history requests. Please try again later.",
        },
      });

      return;
    }

    if (event.payload.roomType === "CHANNEL") {
      const hasAccess =
        await this.roomAuthorizationService.canAccessChannel(
          user.id,
          event.payload.roomId
        );

      if (!hasAccess) {
        this.send(ws, {
          type: "ERROR",
          payload: {
            code: "FORBIDDEN",
            message: "You don't have access to this channel",
          },
        });
        return;
      }
    } else {
      const hasAccess = await this.roomAuthorizationService.canAccessConversation(
        user.id,
        event.payload.roomId
      );

      if (!hasAccess) {
        this.send(ws, {
          type: "ERROR",
          payload: {
            code: "FORBIDDEN",
            message: "You don't have access to this conversation",
          },
        });
        return;
      }
    }


    const result = await this.messageService.getMessageHistory({
      roomId: event.payload.roomId,
      roomType: event.payload.roomType,
      limit: event.payload.limit,
      before: event.payload.before,
    });

    if (!result) {
      this.send(ws, { type: "ERROR", payload: { code: "NOT_FOUND", message: "Message not found" } });
      return;
    }

    this.send(ws, {
      type: "HISTORY_RESPONSE",
      payload: result,
    });
  }

  private async handleTypingUpdate(
    ws: WebSocket,
    event: Extract<ClientWsEvent, { type: "TYPING_UPDATE" }>
  ): Promise<void> {
    const user = this.authenticatedSockets.get(ws);

    if (!user) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "UNAUTHORIZED",
          message: "Authentication required",
        },
      });
      return;

    }

    if (!this.checkRateLimit(user.id, "TYPING_UPDATE")) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "RATE_LIMITED",
          message: "Too many typing update requests. Please try again later.",
        },
      });

      return;
    }

    if (event.payload.roomType === "CHANNEL") {

      const hasAccess =
        await this.roomAuthorizationService.canAccessChannel(
          user.id,
          event.payload.roomId
        );

      if (!hasAccess) {
        this.send(ws, {
          type: "ERROR",
          payload: {
            code: "FORBIDDEN",
            message: "You don't have access to this channel",
          },
        });
        return;
      }
    } else {
      const hasAccess = await this.roomAuthorizationService.canAccessConversation(
        user.id,
        event.payload.roomId
      );

      if (!hasAccess) {
        this.send(ws, {
          type: "ERROR",
          payload: {
            code: "FORBIDDEN",
            message: "You don't have access to this conversation",
          },
        });
        return;
      }
    }


    const roomKey: RoomKey =
      event.payload.roomType === "CHANNEL"
        ? `channel:${event.payload.roomId}`
        : `conversation:${event.payload.roomId}`;

    const socketRooms = this.roomManager.getSocketRooms(ws);

    if (!socketRooms.has(roomKey)) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "BAD_REQUEST",
          message: "Join the room before sending typing updates",
        },
      });
      return;
    }

    if (event.payload.isTyping) {
      this.typingManager.startTyping(
        user.id,
        user.username,
        event.payload.roomId,
        event.payload.roomType,
        5000
      );
    } else {
      this.typingManager.stopTyping(
        user.id,
        event.payload.roomId,
        event.payload.roomType
      );
    }

    this.publishTyping(
      {
        roomId: event.payload.roomId,
        roomType: event.payload.roomType,
        userId: user.id,
        username: user.username,
      },
      event.payload.isTyping
    );
  }

  /** Tells the room, on every gateway. A lost event is harmless: clients drop stale typists. */
  private publishTyping(
    typist: { roomId: string; roomType: RoomType; userId: UserId; username: string },
    isTyping: boolean
  ): void {
    const { roomId, roomType, userId, username } = typist;
    this.publishRedisEvent({
      type: "TYPING_UPDATE",
      roomId,
      roomType,
      payload: { userId, username, isTyping },
    }).catch((error) => {
      redisPublishFailures.inc();
      logger.error({ err: error, roomId }, "failed to publish typing to Redis");
    });
  }

  private async handleRoomRead(
    ws: WebSocket,
    event: Extract<ClientWsEvent, { type: "ROOM_READ" }>
  ): Promise<void> {
    const user = this.authenticatedSockets.get(ws);
    if (!user) return;

    // Read markers are best-effort: drop silently instead of erroring the client.
    if (!this.checkRateLimit(user.id, "ROOM_READ")) return;

    const { roomId, roomType, messageId } = event.payload;
    let recipientIds: UserId[] = [user.id];

    if (roomType === "CHANNEL") {
      if (!(await this.roomAuthorizationService.canAccessChannel(user.id, roomId))) return;
    } else {
      const participants = await this.roomAuthorizationService.getConversationParticipants(roomId);
      if (!participants || !participants.includes(user.id)) return;
      recipientIds = participants;
    }

    const state = await this.readStateService.markRead(user.id, roomId, roomType, messageId);
    if (!state) return;

    try {
      await this.publishRedisEvent({
        type: "READ_UPDATE",
        roomId,
        roomType,
        recipientIds,
        payload: {
          userId: user.id,
          lastReadMessageId: state.lastReadMessageId,
          lastReadAt: state.lastReadAt.toISOString(),
        },
      });
    } catch (error) {
      redisPublishFailures.inc();
      logger.error({ err: error, roomId }, "failed to publish read update to Redis");
    }
  }

  private async handleRoomUnread(
    ws: WebSocket,
    event: Extract<ClientWsEvent, { type: "ROOM_UNREAD" }>
  ): Promise<void> {
    const user = this.authenticatedSockets.get(ws);
    if (!user || !this.checkRateLimit(user.id, "ROOM_UNREAD")) return;

    const { roomId, roomType, messageId } = event.payload;
    const hasAccess =
      roomType === "CHANNEL"
        ? await this.roomAuthorizationService.canAccessChannel(user.id, roomId)
        : await this.roomAuthorizationService.canAccessConversation(user.id, roomId);
    if (!hasAccess) return;

    const state = await this.readStateService.markUnread(user.id, roomId, roomType, messageId);
    if (!state) return;

    try {
      // Only your own tabs hear about it — a partner's "Read" receipt shouldn't flip back.
      await this.publishRedisEvent({
        type: "READ_UPDATE",
        roomId,
        roomType,
        recipientIds: [user.id],
        payload: {
          userId: user.id,
          lastReadMessageId: state.lastReadMessageId,
          lastReadAt: state.lastReadAt.toISOString(),
          markedUnread: true,
        },
      });
    } catch (error) {
      redisPublishFailures.inc();
      logger.error({ err: error, roomId }, "failed to publish unread marker to Redis");
    }
  }

  private async handleMessageMutation(
    ws: WebSocket,
    event: Extract<ClientWsEvent, { type: "MESSAGE_EDIT" | "MESSAGE_DELETE" }>
  ): Promise<void> {
    const user = this.authenticatedSockets.get(ws);
    if (!user) return;

    if (!this.checkRateLimit(user.id, event.type)) {
      this.send(ws, {
        type: "ERROR",
        payload: { code: "RATE_LIMITED", message: "Too many changes. Please try again later." },
      });
      return;
    }

    // People who left or were removed can't change the room's history, even their own messages.
    const target = await this.messageService.getMessage(event.payload.messageId);
    const hasAccess = target?.channelId
      ? await this.roomAuthorizationService.canAccessChannel(user.id, target.channelId)
      : target?.conversationId
        ? await this.roomAuthorizationService.canAccessConversation(user.id, target.conversationId)
        : false;

    if (!hasAccess) {
      this.send(ws, { type: "ERROR", payload: { code: "NOT_FOUND", message: "Message not found" } });
      return;
    }

    const result =
      event.type === "MESSAGE_EDIT"
        ? await this.messageService.editMessage(user.id, event.payload.messageId, event.payload.content)
        : await this.messageService.deleteMessage(user.id, event.payload.messageId, async (message) => {
          if (!message.channelId) return false;
          return can(
            await this.roomAuthorizationService.getChannelRole(user.id, message.channelId),
            "MODERATE_MESSAGES"
          );
        });

    if (!result.ok) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: result.code,
          message: result.code === "FORBIDDEN" ? "You can't change this message" : "Message not found",
        },
      });
      return;
    }

    const { message, roomId, roomType } = result;

    try {
      await this.publishRedisEvent(
        event.type === "MESSAGE_EDIT"
          ? { type: "MESSAGE_UPDATED", roomId, roomType, payload: { message } }
          : {
              type: "MESSAGE_DELETED",
              roomId,
              roomType,
              payload: { messageId: message.id, ...(await this.threadAfter(message)) },
            }
      );
    } catch (error) {
      redisPublishFailures.inc();
      logger.error({ err: error, roomId: result.roomId }, "failed to publish message change to Redis");
    }
  }

  /**
   * After a reply is added or deleted: its thread, so clients can show the right
   * count without having every reply loaded. Empty for other messages, and if the
   * lookup fails — that must not hold back the event itself.
   */
  private async threadAfter(
    reply: { threadRootId: string | null }
  ): Promise<{ threadRootId?: string; thread?: ThreadSummary | null }> {
    const { threadRootId } = reply;
    if (!threadRootId) return {};
    try {
      return { threadRootId, thread: await this.messageService.getThreadSummary(threadRootId) };
    } catch (error) {
      logger.error({ err: error, threadRootId }, "failed to read the thread summary");
      return { threadRootId };
    }
  }

  private async handlePinSet(
    ws: WebSocket,
    event: Extract<ClientWsEvent, { type: "PIN_SET" }>
  ): Promise<void> {
    const user = this.authenticatedSockets.get(ws);
    if (!user) return;

    if (!this.checkRateLimit(user.id, "PIN_SET")) {
      this.send(ws, { type: "ERROR", payload: { code: "RATE_LIMITED", message: "Too many pins. Please try again later." } });
      return;
    }

    const message = await this.messageService.getMessage(event.payload.messageId);
    const roomId = message?.channelId ?? message?.conversationId;
    const roomType: RoomType = message?.channelId ? "CHANNEL" : "CONVERSATION";
    const hasAccess =
      message && roomId
        ? roomType === "CHANNEL"
          ? await this.roomAuthorizationService.canAccessChannel(user.id, roomId)
          : await this.roomAuthorizationService.canAccessConversation(user.id, roomId)
        : false;

    if (!message || !roomId || !hasAccess) {
      this.send(ws, { type: "ERROR", payload: { code: "NOT_FOUND", message: "Message not found" } });
      return;
    }

    const changed = await this.messageService.setPin(user.id, message, event.payload.pinned);
    if (!changed) return;

    try {
      await this.publishRedisEvent({
        type: "PIN_UPDATE",
        roomId,
        roomType,
        payload: { messageId: message.id, userId: user.id, pinned: event.payload.pinned },
      });
    } catch (error) {
      redisPublishFailures.inc();
      logger.error({ err: error, roomId }, "failed to publish pin to Redis");
    }
  }

  private async handleReactionSet(
    ws: WebSocket,
    event: Extract<ClientWsEvent, { type: "REACTION_SET" }>
  ): Promise<void> {
    const user = this.authenticatedSockets.get(ws);
    if (!user) return;

    if (!this.checkRateLimit(user.id, "REACTION_SET")) {
      this.send(ws, {
        type: "ERROR",
        payload: { code: "RATE_LIMITED", message: "Too many reactions. Please try again later." },
      });
      return;
    }

    const message = await this.messageService.getMessage(event.payload.messageId);
    const roomId = message?.channelId ?? message?.conversationId;
    const roomType: RoomType = message?.channelId ? "CHANNEL" : "CONVERSATION";

    const hasAccess =
      message && roomId
        ? roomType === "CHANNEL"
          ? await this.roomAuthorizationService.canAccessChannel(user.id, roomId)
          : await this.roomAuthorizationService.canAccessConversation(user.id, roomId)
        : false;

    if (!message || !roomId || !hasAccess) {
      this.send(ws, { type: "ERROR", payload: { code: "NOT_FOUND", message: "Message not found" } });
      return;
    }

    const { emoji, active } = event.payload;
    const changed = await this.messageService.setReaction(user.id, message, emoji, active);
    if (!changed) return;

    try {
      await this.publishRedisEvent({
        type: "REACTION_UPDATE",
        roomId,
        roomType,
        payload: { messageId: message.id, userId: user.id, emoji, active },
      });
    } catch (error) {
      redisPublishFailures.inc();
      logger.error({ err: error, roomId }, "failed to publish reaction to Redis");
    }
  }

  // Presence goes only to the user's DM partners and server co-members, on
  // whichever gateway they're connected to.
  private broadcastPresence(userId: UserId): void {
    this.roomAuthorizationService
      .getPresenceAudience(userId)
      .then((audience) => this.presenceManager.publish(userId, audience))
      .catch((error) => {
        redisPublishFailures.inc();
        logger.error({ err: error, userId }, "failed to broadcast presence");
      });
  }

  // Renews this gateway's lease and signs out the users of gateways that died.
  private async maintainPresence(): Promise<void> {
    if (this.maintainingPresence) return; // Redis is slow or down; the last run is still waiting
    this.maintainingPresence = true;
    try {
      const cameOnline = await this.presenceManager.renew(() => this.connectionManager.userIds);
      const wentOffline = await this.presenceManager.sweep();
      if (wentOffline.length > 0) {
        logger.warn({ users: wentOffline.length }, "signed out users of a gateway that stopped");
      }
      for (const userId of [...cameOnline, ...wentOffline]) this.broadcastPresence(userId);
    } catch (error) {
      logger.error({ err: error }, "failed to maintain presence");
    } finally {
      this.maintainingPresence = false;
    }
  }

  private async handlePresenceSet(
    ws: WebSocket,
    event: Extract<ClientWsEvent, { type: "PRESENCE_SET" }>
  ): Promise<void> {
    const user = this.authenticatedSockets.get(ws);

    if (!user) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "UNAUTHORIZED",
          message: "Authentication required",
        },
      });
      return;
    }

    if (!this.checkRateLimit(user.id, "PRESENCE_SET")) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "RATE_LIMITED",
          message: "Too many Presence requests. Please try again later.",
        },
      });

      return;
    }

    const { status } = event.payload;

    if (!["ONLINE", "IDLE", "DND"].includes(status)) {
      this.send(ws, {
        type: "ERROR",
        payload: {
          code: "BAD_REQUEST",
          message: "Invalid presence status",
        },
      });
      return;
    }

    await this.presenceManager.setStatus(user.id, status);
    this.broadcastPresence(user.id);
  }

  private endSession(ws: WebSocket): void {
    ws.close(CloseCodes.SESSION_ENDED, "Session ended");
    // It must not receive anything more, even if it won't finish closing.
    this.roomManager.removeSocketFromAllRooms(ws);
    setTimeout(() => ws.terminate(), 1_000);
  }

  private async closeDeadSessions(): Promise<void> {
    try {
      const checked = [...this.socketSessions];
      const live = await checkActiveSessions([...new Set(checked.map(([, sessionId]) => sessionId))]);
      for (const [ws, sessionId] of checked) if (!live.has(sessionId)) this.endSession(ws);
    } catch (error) {
      logger.error({ err: error }, "failed to check sessions");
    }
  }

  private heartbeat(): void {

    for (const client of this.wss.clients) {

      if (client.readyState !== WebSocket.OPEN) {
        continue;
      }

      if (this.aliveSockets.get(client) === false) {
        heartbeatTerminations.inc();
        client.terminate();
        this.aliveSockets.delete(client);
        continue;
      }

      this.aliveSockets.set(client, false);
      client.ping();
    }
  }




  public shutdown(): Promise<void> {
    // If shutdown is already running, reuse the same Promise.
    if (this.shutdownPromise) {
      return this.shutdownPromise;
    }

    this.isShuttingDown = true;

    clearInterval(this.heartbeatInterval);
    clearInterval(this.typingCleanupInterval);
    clearInterval(this.presenceInterval);
    clearInterval(this.sessionCheckInterval);

    this.presenceManager.release().catch((error) => {
      logger.error({ err: error }, "failed to release presence");
    });

    this.rateLimiter.shutdown();

    const CLIENT_GRACE_MS = 1_000;
    const CLOSE_TIMEOUT_MS = 1_500;

    this.shutdownPromise = new Promise<void>((resolve) => {
      let settled = false;

      const finish = (reason: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(forceTimer);
        clearTimeout(closeTimer);
        logger.info({ reason }, "WebSocket server closed");
        resolve();
      };

      // Ask clients to close gracefully...
      for (const client of this.wss.clients) {
        client.close(1001, "Server shutting down");
      }

      // ...then force-terminate any that haven't finished the close handshake.
      const forceTimer = setTimeout(() => {
        for (const client of this.wss.clients) {
          client.terminate();
        }
      }, CLIENT_GRACE_MS);

      // Under Bun the close callback may never fire while sockets were open,
      // so never let it block process exit.
      const closeTimer = setTimeout(() => finish("timeout"), CLOSE_TIMEOUT_MS);

      // Stop accepting new connections.
      this.wss.close((error) => {
        if (error) {
          logger.error({ err: error }, "WebSocket server close error");
        }
        finish("closed");
      });
    });

    return this.shutdownPromise;
  }

  private checkRateLimit(
    userId: UserId,
    eventType: keyof typeof this.rateLimits
  ): boolean {
    const config = this.rateLimits[eventType];

    const allowed = this.rateLimiter.allow(
      userId,
      eventType,
      config.limit,
      config.windowMs
    );

    if (!allowed) rateLimited.inc({ event: eventType });
    return allowed;
  }

  private handleExpiredTypingSessions(): void {
    for (const session of this.typingManager.getExpiredSessions()) {
      this.publishTyping(session, false);
    }
  }

  private async initializeRedisSubscriber(): Promise<void> {
    await subscriber.subscribe(ROOM_EVENTS_CHANNEL, (rawMessage) => {
      redisEventsReceived.inc();
      let parsed: unknown;

      try {
        parsed = JSON.parse(rawMessage);
      } catch {
        redisEventsInvalid.inc();
        logger.error("invalid JSON received from Redis");
        return;
      }

      const result = RedisRoomEventSchema.safeParse(parsed);

      if (!result.success) {
        redisEventsInvalid.inc();
        logger.error({ issues: result.error.issues }, "invalid Redis room event");
        return;
      }

      const event = result.data;

      this.broadcastRedisEvent(event);
    });

    // From here on "ready" means reconnected, and subscribed again. Redis doesn't
    // keep what was published in between.
    subscriber.on("ready", () => void this.catchUp("redis_reconnected"));

    logger.info({ channel: ROOM_EVENTS_CHANNEL }, "subscribed to Redis");
  }

  /**
   * Call when events may have been missed. Whatever they said is in the
   * database: corrects who is connected and in which rooms, then has clients
   * reload what they show.
   */
  private async catchUp(reason: "redis_reconnected" | "events_missed"): Promise<void> {
    if (this.isShuttingDown) return;
    resyncs.inc({ reason });
    this.catchUpAgain = true;
    if (this.catchingUp) return;
    this.catchingUp = true;

    while (this.catchUpAgain && !this.isShuttingDown) {
      this.catchUpAgain = false;
      logger.warn({ reason }, "events may have been missed; catching up");
      this.membershipVersion++; // queries in flight may predate a change we didn't hear about
      await this.closeDeadSessions();

      const userIds = [...this.connectionManager.userIds];
      for (let i = 0; i < userIds.length; i += CATCH_UP_BATCH) {
        await Promise.all(userIds.slice(i, i + CATCH_UP_BATCH).map((userId) => this.catchUpUser(userId)));
      }
    }
    this.catchingUp = false;
  }

  private async catchUpUser(userId: UserId): Promise<void> {
    const sockets = [...this.connectionManager.getConnections(userId)];
    if (!(await this.syncRoomsOrClose(userId, sockets))) return;
    // Only now: what is sent from here on arrives live, the rest is in the database.
    for (const socket of sockets) this.send(socket, { type: "RESYNC", payload: {} });
  }

  /** If the rooms can't be read, we don't know what the sockets may still receive, so they must reconnect. */
  private async syncRoomsOrClose(userId: UserId, sockets: Iterable<WebSocket>): Promise<boolean> {
    try {
      await this.syncRooms(userId, sockets);
      return true;
    } catch (error) {
      logger.error({ err: error, userId }, "failed to sync a user's rooms");
      for (const socket of [...this.connectionManager.getConnections(userId)]) {
        socket.close(1011, "Please reconnect");
      }
      return false;
    }
  }

  private sendToRoom(roomKey: RoomKey, event: ServerWsEvent): void {
    for (const socket of this.roomManager.getRoomMembers(roomKey)) this.send(socket, event);
  }

  /** The API committed a change to who is in a server or which channels it has. */
  private handleServerChange(event: RedisServerChange): void {
    const { serverId } = event;
    const serverRoom: RoomKey = `server:${serverId}`;
    this.membershipVersion++;

    switch (event.type) {
      case "MEMBER_ADDED":
      case "MEMBER_REMOVED": {
        const { userId } = event.payload;
        const sockets = this.connectionManager.getConnections(userId);
        const serverEvent: ServerWsEvent =
          event.type === "MEMBER_ADDED"
            ? { type: "MEMBER_ADDED", payload: { serverId, userId } }
            : { type: "MEMBER_REMOVED", payload: { serverId, userId, kicked: event.payload.kicked } };

        // The user hears about it on all their devices, whether or not they're in the room.
        if (event.type === "MEMBER_REMOVED") {
          for (const socket of sockets) this.roomManager.leaveRoom(serverRoom, socket);
        }
        this.sendToRoom(serverRoom, serverEvent);
        for (const socket of sockets) {
          if (!this.roomManager.getSocketRooms(socket).has(serverRoom)) this.send(socket, serverEvent);
        }

        if (sockets.size === 0) return;
        void this.syncRoomsOrClose(userId, sockets).then((synced) => {
          // New co-members haven't seen this user's presence yet.
          if (synced && event.type === "MEMBER_ADDED") this.broadcastPresence(userId);
        });
        return;
      }

      case "MEMBER_UPDATED": {
        this.sendToRoom(serverRoom, { type: "MEMBER_UPDATED", payload: { serverId, ...event.payload } });
        return;
      }

      case "CHANNEL_UPDATED": {
        this.sendToRoom(serverRoom, {
          type: "CHANNEL_UPDATED",
          payload: { serverId, channel: event.payload.channel },
        });
        return;
      }

      case "CHANNEL_CREATED": {
        const { channel } = event.payload;
        for (const socket of this.roomManager.getRoomMembers(serverRoom)) {
          this.roomManager.joinRoom(`channel:${channel.id}`, socket);
        }
        this.sendToRoom(serverRoom, { type: "CHANNEL_CREATED", payload: { serverId, channel } });
        return;
      }

      case "CHANNEL_DELETED": {
        const { channelId } = event.payload;
        this.roomManager.closeRoom(`channel:${channelId}`);
        this.sendToRoom(serverRoom, { type: "CHANNEL_DELETED", payload: { serverId, channelId } });
        return;
      }

      case "SERVER_DELETED": {
        for (const channelId of event.payload.channelIds) this.roomManager.closeRoom(`channel:${channelId}`);
        this.sendToRoom(serverRoom, { type: "SERVER_DELETED", payload: { serverId } });
        this.roomManager.closeRoom(serverRoom);
        return;
      }
    }
  }

  private broadcastRedisEvent(event: RedisRoomEvent): void {
    if (event.type === "EVENTS_MISSED") {
      void this.catchUp("events_missed");
      return;
    }

    if ("serverId" in event) {
      this.handleServerChange(event);
      return;
    }

    if (event.type === "SESSIONS_ENDED") {
      const ended = new Set(event.payload.sessionIds);
      for (const socket of [...this.connectionManager.getConnections(event.userId)]) {
        const sessionId = this.socketSessions.get(socket);
        if (sessionId && ended.has(sessionId)) this.endSession(socket);
      }
      return;
    }

    if (event.type === "PRESENCE_UPDATE") {
      const { userId } = event.payload;
      const recipients = new Set<WebSocket>();
      for (const serverId of event.serverIds) {
        for (const socket of this.roomManager.getRoomMembers(`server:${serverId}`)) recipients.add(socket);
      }
      for (const peerId of event.peerIds) {
        for (const socket of this.connectionManager.getConnections(peerId)) recipients.add(socket);
      }
      for (const socket of this.connectionManager.getConnections(userId)) recipients.delete(socket);

      const serverEvent: ServerWsEvent = { type: "PRESENCE_UPDATE", payload: event.payload };
      for (const socket of recipients) this.send(socket, serverEvent);
      return;
    }

    if (event.type === "READ_UPDATE") {
      const serverEvent: ServerWsEvent = {
        type: "READ_UPDATE",
        payload: { roomId: event.roomId, roomType: event.roomType, ...event.payload },
      };
      for (const recipientId of event.recipientIds) {
        for (const socket of this.connectionManager.getConnections(recipientId)) {
          this.send(socket, serverEvent);
        }
      }
      return;
    }

    const roomKey: RoomKey =
      event.roomType === "CHANNEL"
        ? `channel:${event.roomId}`
        : `conversation:${event.roomId}`;

    if (event.type === "TYPING_UPDATE") {
      const serverEvent: ServerWsEvent = {
        type: "TYPING_UPDATE",
        payload: { roomId: event.roomId, roomType: event.roomType, ...event.payload },
      };
      const ownSockets = this.connectionManager.getConnections(event.payload.userId);
      for (const socket of this.roomManager.getRoomMembers(roomKey)) {
        if (!ownSockets.has(socket)) this.send(socket, serverEvent);
      }
      return;
    }

    if (event.type === "PIN_UPDATE") {
      const serverEvent: ServerWsEvent = {
        type: "PIN_UPDATE",
        payload: { roomId: event.roomId, roomType: event.roomType, ...event.payload },
      };
      for (const socket of this.roomManager.getRoomMembers(roomKey)) this.send(socket, serverEvent);
      return;
    }

    if (event.type === "REACTION_UPDATE") {
      const serverEvent: ServerWsEvent = {
        type: "REACTION_UPDATE",
        payload: { roomId: event.roomId, roomType: event.roomType, ...event.payload },
      };
      for (const socket of this.roomManager.getRoomMembers(roomKey)) this.send(socket, serverEvent);
      return;
    }

    if (event.type === "MESSAGE_UPDATED" || event.type === "MESSAGE_DELETED") {
      const serverEvent: ServerWsEvent =
        event.type === "MESSAGE_UPDATED"
          ? { type: "MESSAGE_UPDATED", payload: { message: event.payload.message, roomId: event.roomId, roomType: event.roomType } }
          : { type: "MESSAGE_DELETED", payload: { ...event.payload, roomId: event.roomId, roomType: event.roomType } };
      for (const socket of this.roomManager.getRoomMembers(roomKey)) this.send(socket, serverEvent);
      return;
    }

    // Sockets of participants that aren't subscribed yet (e.g. the DM was
    // created after they connected) join the room before the broadcast.
    for (const participantId of event.participantIds ?? []) {
      for (const socket of this.connectionManager.getConnections(participantId)) {
        this.roomManager.joinRoom(roomKey, socket);
      }
    }

    const members = this.roomManager.getRoomMembers(roomKey);

    const serverEvent: ServerWsEvent = {
      type: "MESSAGE_NEW",
      payload: {
        message: event.payload.message,
        roomId: event.roomId,
        roomType: event.roomType,
        clientTempId: event.payload.clientTempId,
        thread: event.payload.thread,
      },
    };

    // Persisted → fanned out here (crosses Redis, so it includes cross-instance hops).
    deliveryLag.observe(
      Math.max(0, (Date.now() - event.payload.message.createdAt.getTime()) / 1000)
    );

    let delivered = 0;
    for (const memberSocket of members) {
      if (memberSocket.readyState !== WebSocket.OPEN) continue;
      this.send(memberSocket, serverEvent);
      delivered++;
    }

    fanoutRecipients.observe(delivered);
    messagesDelivered.inc(delivered);
  }

  private async publishRedisEvent(event: RedisRoomEvent): Promise<void> {
    const stopTimer = redisPublishDuration.startTimer();
    try {
      await publisher.publish(
        ROOM_EVENTS_CHANNEL,
        JSON.stringify(event)
      );
    } catch (error) {
      // Typing isn't worth catching up on, and the notice already repeats itself.
      if (event.type !== "TYPING_UPDATE" && event.type !== "EVENTS_MISSED") this.noticeMissedEvent();
      throw error;
    } finally {
      stopTimer();
    }
  }

}
