import { afterAll, afterEach, beforeAll, beforeEach, expect, setDefaultTimeout, test } from "bun:test";

import {
  Client,
  prepareDatabase,
  RedisProxy,
  startApi,
  startGateway,
  stopAll,
  type Api,
  type Gateway,
  type User,
} from "./cluster";

/**
 * Redis forgets what a gateway wasn't there to hear. `steady` and `api` always
 * reach Redis; `flaky` goes through a proxy that the tests interrupt.
 */
setDefaultTimeout(30_000);

/** Reconnecting backs off, so give it a little longer than other events. */
const RECOVERY_MS = 10_000;
const SESSION_ENDED = 4001;

let api: Api;
let steady: Gateway;
let flaky: Gateway;
let proxy: RedisProxy;

beforeAll(async () => {
  await prepareDatabase();
  proxy = await RedisProxy.start();
  [api, steady, flaky] = await Promise.all([startApi(), startGateway(), startGateway({ REDIS_URL: proxy.url })]);
});

afterEach(() => proxy.restore());

afterAll(async () => {
  await stopAll();
  proxy.stop();
});

let owner: User;
let member: User;
beforeEach(async () => {
  [owner, member] = [await api.signUp(), await api.signUp()];
});

const caughtUp = (client: Client) => client.next("RESYNC", () => true, RECOVERY_MS);

/** Sends a message and waits until it's stored. */
async function say(client: Client, channelId: string, content: string): Promise<void> {
  client.say(channelId, content);
  await client.next("MESSAGE_ACK", (payload) => payload.message.content === content);
}

/** Time for something that shouldn't arrive to arrive anyway. */
const settle = () => Bun.sleep(400);

test("people are told to catch up on what their gateway missed", async () => {
  const server = await api.createServer(owner, member);
  const ownerSocket = await Client.connect(steady, owner);
  const memberSocket = await Client.connect(flaky, member);

  proxy.cut();
  await say(ownerSocket, server.channelId, "missed");
  await settle();
  expect(memberSocket.heard("missed")).toBe(false);

  proxy.restore();
  await caughtUp(memberSocket);
  const history = await api.requestRaw(member, "GET", `/api/channels/${server.channelId}/messages`);
  expect(JSON.stringify(history)).toContain('"missed"');

  await say(ownerSocket, server.channelId, "live again");
  await memberSocket.hears("live again");
  // Nothing went wrong for people on the other gateway.
  expect(ownerSocket.received("RESYNC")).toBeUndefined();
});

test("someone kicked while their gateway was cut off stops receiving messages", async () => {
  const server = await api.createServer(owner, member);
  const kept = await api.createServer(owner, member);
  const ownerSocket = await Client.connect(steady, owner);
  const memberSocket = await Client.connect(flaky, member);

  proxy.cut();
  await api.requestRaw(owner, "DELETE", `/api/servers/${server.id}/members/${member.id}`);
  proxy.restore();
  await caughtUp(memberSocket);

  await say(ownerSocket, server.channelId, "secret");
  await say(ownerSocket, kept.channelId, "not secret");
  await memberSocket.hears("not secret");
  await settle();
  expect(memberSocket.heard("secret")).toBe(false);
});

test("someone who joined while their gateway was cut off receives messages", async () => {
  const server = await api.createServer(owner);
  const ownerSocket = await Client.connect(steady, owner);
  const memberSocket = await Client.connect(flaky, member);

  proxy.cut();
  await api.request(member, "POST", "/api/servers/join", { inviteCode: server.inviteCode });
  proxy.restore();
  await caughtUp(memberSocket);

  await say(ownerSocket, server.channelId, "welcome");
  await memberSocket.hears("welcome");
});

test("signing out while the gateway was cut off closes the connection", async () => {
  const other = await Client.connect(flaky, owner);
  const tab = await Client.connect(flaky, member);

  proxy.cut();
  await api.requestRaw(member, "POST", "/api/auth/logout");
  await settle();
  expect(tab.socket.readyState).toBe(WebSocket.OPEN);

  // The regular check only runs every minute.
  proxy.restore();
  expect(await Promise.race([tab.closed, Bun.sleep(RECOVERY_MS)])).toBe(SESSION_ENDED);
  expect(other.socket.readyState).toBe(WebSocket.OPEN);
});

test("a message lost on its way to Redis still reaches people on other gateways", async () => {
  const server = await api.createServer(owner, member);
  const ownerSocket = await Client.connect(flaky, owner);
  const memberSocket = await Client.connect(steady, member);

  proxy.freeze();
  await say(ownerSocket, server.channelId, "lost");
  await settle();
  proxy.cut();
  proxy.restore();

  await caughtUp(memberSocket);
  expect(memberSocket.heard("lost")).toBe(false);
});

test("a kick takes effect even if the API couldn't reach Redis", async () => {
  const apiProxy = await RedisProxy.start();
  const flakyApi = await startApi({ REDIS_URL: apiProxy.url });
  const server = await api.createServer(owner, member);
  const ownerSocket = await Client.connect(steady, owner);
  const memberSocket = await Client.connect(steady, member);

  apiProxy.cut();
  await settle();
  await flakyApi.requestRaw(owner, "DELETE", `/api/servers/${server.id}/members/${member.id}`);
  expect(memberSocket.received("RESYNC")).toBeUndefined();

  apiProxy.restore();
  await caughtUp(memberSocket);
  await say(ownerSocket, server.channelId, "secret");
  await settle();
  expect(memberSocket.heard("secret")).toBe(false);
  apiProxy.stop();
});
