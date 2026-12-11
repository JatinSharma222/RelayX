import { createId } from "@paralleldrive/cuid2";
import {
  ROOM_EVENTS_CHANNEL,
  type PresenceStatus,
  type UserId,
  type UserPresence,
} from "@repo/shared";

import { publisher } from "../lib/redis";

type ChosenStatus = Exclude<PresenceStatus, "OFFLINE">;

/** Who should hear about a user's presence: everyone in these servers, and these DM partners. */
export type PresenceAudience = { serverIds: string[]; peerIds: UserId[] };

/** How long a gateway that stopped renewing (crashed) keeps its users online. */
export const PRESENCE_LEASE_MS = Math.max(1_000, Number(process.env.WS_PRESENCE_LEASE_MS) || 30_000);

const LAST_SEEN_TTL_SECONDS = 30 * 24 * 60 * 60;

// Sorted set: gateway id → when its lease expires (ms).
const LEASES_KEY = "relayx:presence:gateways";
// Set: the users connected to one gateway, so others can clean up after it.
const gatewayKey = (gatewayId: string) => `relayx:presence:gateway:${gatewayId}`;
// Hash: one `gateway:<id>` field per gateway the user is connected to, plus
// `status` (only if not ONLINE) and `lastSeenAt`.
const userKey = (userId: UserId) => `relayx:presence:user:${userId}`;
const GATEWAY_FIELD = "gateway:";

const COUNT_GATEWAYS = `
local function countGateways(key)
  local count = 0
  for _, field in ipairs(redis.call('HKEYS', key)) do
    if string.sub(field, 1, 8) == '${GATEWAY_FIELD}' then count = count + 1 end
  end
  return count
end
`;

// Returns 1 if the user just came online. A new session starts as ONLINE.
const CONNECT_SCRIPT = `${COUNT_GATEWAYS}
local first = countGateways(KEYS[1]) == 0
if first then redis.call('HDEL', KEYS[1], 'status') end
redis.call('HSET', KEYS[1], ARGV[1], '1')
redis.call('PERSIST', KEYS[1])
redis.call('SADD', KEYS[2], ARGV[2])
return first and 1 or 0
`;

// Returns 1 if this was the user's last gateway, so they just went offline.
const DISCONNECT_SCRIPT = `${COUNT_GATEWAYS}
redis.call('SREM', KEYS[2], ARGV[2])
if redis.call('HDEL', KEYS[1], ARGV[1]) == 0 then return 0 end
if countGateways(KEYS[1]) > 0 then return 0 end
redis.call('HDEL', KEYS[1], 'status')
redis.call('HSET', KEYS[1], 'lastSeenAt', ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[4])
return 1
`;

// Reads and publishes in one step: if two gateways announce the same user at
// once, whichever event goes out last carries the latest state.
const PUBLISH_SCRIPT = `${COUNT_GATEWAYS}
local status = 'OFFLINE'
if countGateways(KEYS[1]) > 0 then status = redis.call('HGET', KEYS[1], 'status') or 'ONLINE' end
local lastSeenAt = redis.call('HGET', KEYS[1], 'lastSeenAt')
local payload = '{"userId":' .. ARGV[2] .. ',"status":"' .. status .. '","lastSeenAt":' ..
  (lastSeenAt and ('"' .. lastSeenAt .. '"') or 'null') .. '}'
return redis.call('PUBLISH', ARGV[1], '{"type":"PRESENCE_UPDATE",' .. ARGV[3] .. ',"payload":' .. payload .. '}')
`;

/**
 * Presence shared by all gateways through Redis: a user is online while any
 * gateway has a connection of theirs. Commands go out in call order on one
 * connection, so call connect/disconnect as soon as the local state changes.
 */
export class PresenceManager {
  /** New on every start: a restarted gateway is a different one. */
  private readonly gatewayId = createId();
  private readonly field = `${GATEWAY_FIELD}${this.gatewayId}`;

  /** Statuses chosen on this gateway, to restore them if Redis loses its data. */
  private readonly localStatuses = new Map<UserId, ChosenStatus>();

  /** Registers this gateway. Call before accepting connections. */
  public async start(): Promise<void> {
    await publisher.zAdd(LEASES_KEY, { value: this.gatewayId, score: Date.now() + PRESENCE_LEASE_MS });
  }

  /** The user's first connection to this gateway. Resolves to whether they just came online. */
  public async connect(userId: UserId): Promise<boolean> {
    const first = await publisher.eval(CONNECT_SCRIPT, {
      keys: [userKey(userId), gatewayKey(this.gatewayId)],
      arguments: [this.field, userId],
    });
    return first === 1;
  }

  /** The user's last connection to this gateway closed. Resolves to whether they just went offline. */
  public disconnect(userId: UserId): Promise<boolean> {
    this.localStatuses.delete(userId);
    return this.removeFromGateway(this.gatewayId, userId);
  }

  public async setStatus(userId: UserId, status: ChosenStatus): Promise<void> {
    if (status === "ONLINE") {
      this.localStatuses.delete(userId);
      await publisher.hDel(userKey(userId), "status");
    } else {
      this.localStatuses.set(userId, status);
      await publisher.hSet(userKey(userId), "status", status);
    }
  }

  public getPresences(userIds: Iterable<UserId>): Promise<UserPresence[]> {
    return Promise.all(
      [...userIds].map(async (userId) => {
        const fields = await publisher.hGetAll(userKey(userId));
        const online = Object.keys(fields).some((field) => field.startsWith(GATEWAY_FIELD));
        return {
          userId,
          status: online ? ((fields.status as ChosenStatus | undefined) ?? "ONLINE") : "OFFLINE",
          lastSeenAt: fields.lastSeenAt ?? null,
        };
      })
    );
  }

  /** Sends the user's current presence to every gateway, as a PRESENCE_UPDATE room event. */
  public async publish(userId: UserId, audience: PresenceAudience): Promise<void> {
    const recipients = `"serverIds":${JSON.stringify(audience.serverIds)},"peerIds":${JSON.stringify(audience.peerIds)}`;
    await publisher.eval(PUBLISH_SCRIPT, {
      keys: [userKey(userId)],
      arguments: [ROOM_EVENTS_CHANNEL, JSON.stringify(userId), recipients],
    });
  }

  /**
   * Keeps this gateway's users online; call well within PRESENCE_LEASE_MS.
   * Redis may have forgotten us (it restarted, or we stalled and another
   * gateway cleaned up), in which case `localUserIds` are registered again.
   * Resolves to the users that came online because of that.
   */
  public async renew(localUserIds: () => Iterable<UserId>): Promise<UserId[]> {
    const renewed = await publisher.zAdd(
      LEASES_KEY,
      { value: this.gatewayId, score: Date.now() + PRESENCE_LEASE_MS },
      { condition: "XX", CH: true }
    );
    if (renewed === 1) return [];

    await this.start();
    const cameOnline = await Promise.all(
      [...localUserIds()].map(async (userId) => {
        const connected = this.connect(userId);
        const status = this.localStatuses.get(userId);
        if (status) await publisher.hSetNX(userKey(userId), "status", status);
        return (await connected) ? userId : null;
      })
    );
    return cameOnline.filter((userId) => userId !== null);
  }

  /**
   * Cleans up after gateways whose lease ran out. Safe to run on several
   * gateways at once: each user is reported offline by only one of them.
   */
  public async sweep(): Promise<UserId[]> {
    const expired = await publisher.zRangeByScore(LEASES_KEY, "-inf", Date.now());
    const wentOffline: UserId[] = [];

    for (const gatewayId of expired) {
      if (gatewayId === this.gatewayId) continue;
      const userIds = await publisher.sMembers(gatewayKey(gatewayId));
      const offline = await Promise.all(userIds.map((userId) => this.removeFromGateway(gatewayId, userId)));
      wentOffline.push(...userIds.filter((_, index) => offline[index]));
      await publisher.zRem(LEASES_KEY, gatewayId);
    }

    return wentOffline;
  }

  /**
   * On shutdown, shortens the lease instead of signing everyone out: clients
   * reconnect within seconds, and another gateway (or the restarted one)
   * sweeps whoever doesn't come back.
   */
  public async release(): Promise<void> {
    await publisher.zAdd(LEASES_KEY, { value: this.gatewayId, score: Date.now() + PRESENCE_LEASE_MS / 3 });
  }

  private async removeFromGateway(gatewayId: string, userId: UserId): Promise<boolean> {
    const last = await publisher.eval(DISCONNECT_SCRIPT, {
      keys: [userKey(userId), gatewayKey(gatewayId)],
      arguments: [
        `${GATEWAY_FIELD}${gatewayId}`,
        userId,
        new Date().toISOString(),
        String(LAST_SEEN_TTL_SECONDS),
      ],
    });
    return last === 1;
  }
}
