import { createServer, type Server } from "node:http";
import {
  Counter,
  createLogger,
  createMetrics,
  Gauge,
  Histogram,
  LATENCY_BUCKETS,
  metricsHandler,
} from "@repo/observability";

export const logger = createLogger("ws");
export const registry = createMetrics("ws");

const P = "relayx_ws_";

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

export const connectionsOpened = new Counter({
  name: `${P}connections_opened_total`,
  help: "WebSocket connections accepted",
  registers: [registry],
});

export const connectionsClosed = new Counter({
  name: `${P}connections_closed_total`,
  help: "WebSocket connections closed",
  registers: [registry],
});

export const heartbeatTerminations = new Counter({
  name: `${P}heartbeat_terminations_total`,
  help: "Connections terminated for missing heartbeat pongs",
  registers: [registry],
});

export const authAttempts = new Counter({
  name: `${P}auth_total`,
  help: "Connection attempts by result: success, failure (not signed in), limited (too many connections) or error",
  labelNames: ["result"] as const,
  registers: [registry],
});

export const connectionsDropped = new Counter({
  name: `${P}connections_dropped_total`,
  help: "Connections the gateway closed for misbehaving: too_big, flood or too_slow",
  labelNames: ["reason"] as const,
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export const eventsReceived = new Counter({
  name: `${P}events_received_total`,
  help: "Valid client events received, by type",
  labelNames: ["type"] as const,
  registers: [registry],
});

export const eventDuration = new Histogram({
  name: `${P}event_duration_seconds`,
  help: "Time to handle a client event, by type",
  labelNames: ["type"] as const,
  buckets: LATENCY_BUCKETS,
  registers: [registry],
});

export const errorsSent = new Counter({
  name: `${P}errors_sent_total`,
  help: "ERROR events sent to clients, by code",
  labelNames: ["code"] as const,
  registers: [registry],
});

export const rateLimited = new Counter({
  name: `${P}rate_limited_total`,
  help: "Client events rejected by the rate limiter, by event type",
  labelNames: ["event"] as const,
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Messaging pipeline: persist → publish → fan-out
// ---------------------------------------------------------------------------

export const messagesPersisted = new Counter({
  name: `${P}messages_persisted_total`,
  help: "Messages written (or deduplicated) by room type",
  labelNames: ["room_type", "duplicate"] as const,
  registers: [registry],
});

export const messagePersistDuration = new Histogram({
  name: `${P}message_persist_duration_seconds`,
  help: "Time to persist a message in Postgres",
  buckets: LATENCY_BUCKETS,
  registers: [registry],
});

export const redisPublishDuration = new Histogram({
  name: `${P}redis_publish_duration_seconds`,
  help: "Time to publish a room event to Redis",
  buckets: LATENCY_BUCKETS,
  registers: [registry],
});

export const redisPublishFailures = new Counter({
  name: `${P}redis_publish_failures_total`,
  help: "Room events that failed to publish to Redis",
  registers: [registry],
});

export const redisEventsReceived = new Counter({
  name: `${P}redis_events_received_total`,
  help: "Room events received from Redis pub/sub",
  registers: [registry],
});

export const resyncs = new Counter({
  name: `${P}resyncs_total`,
  help: "Times this gateway re-read everything because it may have missed events",
  labelNames: ["reason"] as const,
  registers: [registry],
});

export const redisEventsInvalid = new Counter({
  name: `${P}redis_events_invalid_total`,
  help: "Room events from Redis that failed to parse or validate",
  registers: [registry],
});

export const fanoutRecipients = new Histogram({
  name: `${P}fanout_recipients`,
  help: "Local sockets a room event was delivered to on this instance",
  buckets: [0, 1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500],
  registers: [registry],
});

export const messagesDelivered = new Counter({
  name: `${P}messages_delivered_total`,
  help: "MESSAGE_NEW events written to sockets",
  registers: [registry],
});

export const deliveryLag = new Histogram({
  name: `${P}delivery_lag_seconds`,
  help: "Time from a message being persisted to it being fanned out on this instance",
  buckets: LATENCY_BUCKETS,
  registers: [registry],
});

// ---------------------------------------------------------------------------
// Live state, read at scrape time
// ---------------------------------------------------------------------------

export type GatewayStats = {
  connections: number;
  authenticatedConnections: number;
  onlineUsers: number;
  activeRooms: number;
  outboundBufferedBytes: number;
};

export function registerGatewayGauges(read: () => GatewayStats): void {
  const gauge = (name: string, help: string, pick: (stats: GatewayStats) => number) =>
    new Gauge({
      name: `${P}${name}`,
      help,
      registers: [registry],
      collect() {
        this.set(pick(read()));
      },
    });

  gauge("connections", "Open WebSocket connections", (s) => s.connections);
  gauge("authenticated_connections", "Authenticated WebSocket connections", (s) => s.authenticatedConnections);
  gauge("online_users", "Distinct users with at least one connection", (s) => s.onlineUsers);
  gauge("active_rooms", "Rooms with at least one local member", (s) => s.activeRooms);
  gauge(
    "outbound_buffered_bytes",
    "Bytes queued for sending across all sockets (backpressure)",
    (s) => s.outboundBufferedBytes
  );
}

// ---------------------------------------------------------------------------
// /metrics endpoint
// ---------------------------------------------------------------------------

export function startMetricsServer(port: number): Server {
  const serveMetrics = metricsHandler(registry);

  const server = createServer((req, res) => {
    if (req.url === "/metrics") {
      void serveMetrics(req, res);
      return;
    }
    if (req.url === "/health") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ status: "ok", service: "relayx-ws" }));
      return;
    }
    res.statusCode = 404;
    res.end();
  });

  server.on("error", (error: NodeJS.ErrnoException) => {
    logger.fatal(
      { err: error, port },
      error.code === "EADDRINUSE"
        ? `metrics port ${port} is already in use — stop the other gateway or set WS_METRICS_PORT`
        : "metrics server failed"
    );
    logger.flush();
    process.exit(1);
  });

  server.listen(port, () => logger.info({ port }, "metrics server listening"));
  return server;
}
