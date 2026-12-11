import { createClient } from "redis";
import { ROOM_EVENTS_CHANNEL, type RedisRoomEvent } from "@repo/shared";

import { logger } from "../observability";

/**
 * Publish-only connection, used to tell the gateways about changes made over
 * HTTP. The API works without it: with no offline queue a publish fails at once
 * instead of holding up the request, and the client reconnects by itself.
 */
const publisher = createClient({
  url: process.env.REDIS_URL || "redis://localhost:6379",
  disableOfflineQueue: true,
});

let reachable = true;

publisher.on("ready", () => {
  reachable = true;
  logger.info("Redis connected");
});

publisher.on("error", (err) => {
  // Every reconnect attempt lands here; only log the first one.
  if (reachable) logger.error({ err }, "Redis error");
  reachable = false;
});

export function connectRedis(): void {
  publisher.connect().catch((err) => logger.error({ err }, "Redis connection failed"));
}

/**
 * Call after the change is committed. Never throws: the change itself
 * succeeded, so a missed event must not turn the response into an error.
 */
export async function publishRoomEvent(event: RedisRoomEvent): Promise<void> {
  try {
    await publisher.publish(ROOM_EVENTS_CHANNEL, JSON.stringify(event));
  } catch (err) {
    logger.error({ err, type: event.type }, "failed to publish event to the gateways");
  }
}
