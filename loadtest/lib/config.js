// Shared settings. Override any of these with `-e NAME=value`.

export const BASE_URL = __ENV.BASE_URL || "http://host.docker.internal:3000";
export const WS_URL = __ENV.WS_URL || "ws://host.docker.internal:8080";

/** How long each VU keeps one WebSocket session open before reconnecting. */
export const SESSION_SECONDS = Number(__ENV.SESSION_SECONDS || 30);

/** Gap between messages from one VU. The gateway allows 10 per 10s per user
 *  unless it runs with WS_RATE_LIMIT_MULTIPLIER. */
export const MSG_INTERVAL_MS = Number(__ENV.MSG_INTERVAL || 2000);

export const PASSWORD = "loadtest-password";
export const AUTH_COOKIE = "relayx_access_token";
