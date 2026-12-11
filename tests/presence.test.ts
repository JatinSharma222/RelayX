import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { RedisClient } from "bun";

import {
  Client,
  prepareDatabase,
  REDIS_URL,
  startApi,
  startGateway,
  stopAll,
  type Api,
  type Gateway,
  type User,
} from "./cluster";

setDefaultTimeout(30_000);

// Short, so the tests don't wait long for a dead gateway to be noticed.
const LEASE_MS = 1_500;
const shortLease = { WS_PRESENCE_LEASE_MS: String(LEASE_MS) };

let api: Api;
let one: Gateway;
let two: Gateway;

beforeAll(async () => {
  await prepareDatabase();
  [api, one, two] = await Promise.all([startApi(), startGateway(shortLease), startGateway(shortLease)]);
});

afterAll(stopAll);

/** Two people who share a server. */
async function coMembers(): Promise<{ alice: User; bob: User; channelId: string }> {
  const [alice, bob] = [await api.signUp(), await api.signUp()];
  const { channelId } = await api.createServer(alice, bob);
  return { alice, bob, channelId };
}

const statusInSnapshot = (client: Client, user: User) =>
  client.received("PRESENCE_SNAPSHOT")?.presences.find((presence) => presence.userId === user.id)?.status;

/** Every status of `user` this client was told about after connecting. */
const updatesAbout = (client: Client, user: User) =>
  client.events.flatMap((event) =>
    event.type === "PRESENCE_UPDATE" && event.payload.userId === user.id ? [event.payload.status] : []
  );

const hearsStatus = (client: Client, user: User, status: string) =>
  client.next("PRESENCE_UPDATE", (payload) => payload.userId === user.id && payload.status === status, 5_000);

test("presence crosses gateways", async () => {
  const { alice, bob } = await coMembers();
  const aliceSocket = await Client.connect(one, alice);
  expect(statusInSnapshot(aliceSocket, bob)).toBe("OFFLINE");

  const bobSocket = await Client.connect(two, bob);
  await hearsStatus(aliceSocket, bob, "ONLINE");
  expect(statusInSnapshot(bobSocket, alice)).toBe("ONLINE");

  bobSocket.send({ type: "PRESENCE_SET", payload: { status: "DND" } });
  await hearsStatus(aliceSocket, bob, "DND");

  bobSocket.close();
  expect((await hearsStatus(aliceSocket, bob, "OFFLINE")).lastSeenAt).toBeString();

  // Nobody is told about themselves.
  expect(updatesAbout(aliceSocket, alice)).toEqual([]);
});

test("DM partners without a shared server see each other", async () => {
  const [alice, bob] = [await api.signUp(), await api.signUp()];
  await api.request(alice, "POST", "/api/conversations", { targetUserId: bob.id });
  const aliceSocket = await Client.connect(one, alice);
  await Client.connect(two, bob);
  await hearsStatus(aliceSocket, bob, "ONLINE");
});

test("strangers don't see each other", async () => {
  const [alice, stranger] = [await api.signUp(), await api.signUp()];
  const aliceSocket = await Client.connect(one, alice);
  await Client.connect(two, stranger);
  await Bun.sleep(300);
  expect(updatesAbout(aliceSocket, stranger)).toEqual([]);
});

test("tabs on different gateways count as one person", async () => {
  const { alice, bob } = await coMembers();
  const aliceSocket = await Client.connect(one, alice);
  const firstTab = await Client.connect(one, bob);
  await hearsStatus(aliceSocket, bob, "ONLINE");
  firstTab.send({ type: "PRESENCE_SET", payload: { status: "IDLE" } });
  await hearsStatus(aliceSocket, bob, "IDLE");

  const secondTab = await Client.connect(two, bob);
  firstTab.close();
  await Bun.sleep(400);
  // Opening a second tab keeps the status, and closing one of them changes nothing.
  expect(updatesAbout(aliceSocket, bob)).toEqual(["ONLINE", "IDLE"]);

  secondTab.close();
  await hearsStatus(aliceSocket, bob, "OFFLINE");
});

test("typing crosses gateways and stops by itself", async () => {
  const { alice, bob, channelId } = await coMembers();
  const aliceSocket = await Client.connect(one, alice);
  const bobSocket = await Client.connect(two, bob);

  bobSocket.send({ type: "TYPING_UPDATE", payload: { roomId: channelId, roomType: "CHANNEL", isTyping: true } });
  expect(await aliceSocket.next("TYPING_UPDATE")).toEqual({
    roomId: channelId,
    roomType: "CHANNEL",
    userId: bob.id,
    username: bob.username,
    isTyping: true,
  });
  await aliceSocket.next("TYPING_UPDATE", (payload) => !payload.isTyping, 8_000);
  expect(bobSocket.received("TYPING_UPDATE")).toBeUndefined();
});

test("a crashed gateway's users go offline, unless they're connected elsewhere", async () => {
  const doomed = await startGateway(shortLease);
  const { alice, bob } = await coMembers();
  const carol = await api.signUp();
  await api.createServer(alice, carol);
  const aliceSocket = await Client.connect(one, alice);
  await Client.connect(doomed, bob);
  await Client.connect(doomed, carol);
  await Client.connect(two, carol);
  await hearsStatus(aliceSocket, bob, "ONLINE");

  doomed.process.kill("SIGKILL");
  await hearsStatus(aliceSocket, bob, "OFFLINE");
  await Bun.sleep(LEASE_MS);
  // Two gateways were cleaning up, but only one announced it.
  expect(updatesAbout(aliceSocket, bob)).toEqual(["ONLINE", "OFFLINE"]);
  expect(updatesAbout(aliceSocket, carol)).toEqual(["ONLINE"]);
});

test("restarting a gateway doesn't flicker users who reconnect", async () => {
  const restarting = await startGateway(shortLease);
  const { alice, bob } = await coMembers();
  const aliceSocket = await Client.connect(one, alice);
  await Client.connect(restarting, bob);
  await hearsStatus(aliceSocket, bob, "ONLINE");

  restarting.process.kill("SIGTERM");
  await Client.connect(two, bob);
  await restarting.process.exited;
  await Bun.sleep(LEASE_MS * 2);
  expect(updatesAbout(aliceSocket, bob)).toEqual(["ONLINE"]);
});

test("presence recovers when Redis loses its data", async () => {
  const { alice, bob } = await coMembers();
  const aliceSocket = await Client.connect(one, alice);
  await Client.connect(two, bob).then((socket) =>
    socket.send({ type: "PRESENCE_SET", payload: { status: "DND" } })
  );
  await hearsStatus(aliceSocket, bob, "DND");

  const redis = new RedisClient(REDIS_URL);
  await redis.send("FLUSHDB", []);
  redis.close();
  await Bun.sleep(LEASE_MS);

  const lateTab = await Client.connect(one, alice);
  expect(statusInSnapshot(lateTab, bob)).toBe("DND");
});
