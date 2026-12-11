import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";

import { Client, prepareDatabase, startApi, startGateway, stopAll, type Api, type Gateway } from "./cluster";

setDefaultTimeout(30_000);

let api: Api;
let one: Gateway;
let two: Gateway;

beforeAll(async () => {
  await prepareDatabase();
  [api, one, two] = await Promise.all([startApi(), startGateway(), startGateway()]);
});

afterAll(stopAll);

test("leaving a server stops delivery to every open socket", async () => {
  const [owner, member] = [await api.signUp(), await api.signUp()];
  const server = await api.createServer(owner, member);
  const ownerSocket = await Client.connect(one, owner);
  const memberSockets = [await Client.connect(one, member), await Client.connect(two, member)];

  ownerSocket.say(server.channelId, "before");
  for (const socket of memberSockets) await socket.hears("before");

  // Only the HTTP call: these sockets never send ROOM_LEAVE themselves.
  await api.request(member, "POST", `/api/servers/${server.id}/leave`);
  const isMember = (payload: { userId: string }) => payload.userId === member.id;
  for (const socket of [ownerSocket, ...memberSockets]) await socket.next("MEMBER_REMOVED", isMember);

  await Bun.sleep(200);
  ownerSocket.say(server.channelId, "after");
  await ownerSocket.hears("after");
  await Bun.sleep(300);
  for (const socket of memberSockets) expect(socket.heard("after")).toBe(false);

  memberSockets[0]!.send({ type: "ROOM_JOIN", payload: { roomId: server.channelId, roomType: "CHANNEL" } });
  expect((await memberSockets[0]!.next("ERROR")).code).toBe("FORBIDDEN");
});

test("leaving one server keeps the others", async () => {
  const [owner, member] = [await api.signUp(), await api.signUp()];
  const left = await api.createServer(owner, member);
  const kept = await api.createServer(owner, member);
  const ownerSocket = await Client.connect(one, owner);
  const memberSocket = await Client.connect(two, member);

  await api.request(member, "POST", `/api/servers/${left.id}/leave`);
  await memberSocket.next("MEMBER_REMOVED");
  await Bun.sleep(200);

  ownerSocket.say(kept.channelId, "still here");
  await memberSocket.hears("still here");
});

test("joining a server delivers its messages without reconnecting", async () => {
  const [owner, member] = [await api.signUp(), await api.signUp()];
  const server = await api.createServer(owner);
  const ownerSocket = await Client.connect(one, owner);
  const memberSocket = await Client.connect(two, member);

  await api.request(member, "POST", "/api/servers/join", { inviteCode: server.inviteCode });
  await ownerSocket.next("MEMBER_ADDED", (payload) => payload.userId === member.id);
  await memberSocket.next("MEMBER_ADDED", (payload) => payload.serverId === server.id);
  await Bun.sleep(200);

  ownerSocket.say(server.channelId, "welcome");
  await memberSocket.hears("welcome");
});

test("new and deleted channels reach members on other gateways", async () => {
  const [owner, member, outsider] = [await api.signUp(), await api.signUp(), await api.signUp()];
  const server = await api.createServer(owner, member);
  const ownerSocket = await Client.connect(one, owner);
  const memberSocket = await Client.connect(two, member);
  const outsiderSocket = await Client.connect(two, outsider);

  const channel = await api.request(owner, "POST", `/api/servers/${server.id}/channels`, { name: "fresh" });
  const created = await memberSocket.next("CHANNEL_CREATED");
  expect(created.serverId).toBe(server.id);
  expect(created.channel).toEqual(channel);

  ownerSocket.say(channel.id, "first post");
  await memberSocket.hears("first post");

  await api.request(owner, "DELETE", `/api/servers/${server.id}/channels/${channel.id}`);
  expect(await memberSocket.next("CHANNEL_DELETED")).toEqual({ serverId: server.id, channelId: channel.id });
  expect(outsiderSocket.events.some((event) => event.type.startsWith("CHANNEL_"))).toBe(false);
});

test("deleting a server tells its members", async () => {
  const [owner, member] = [await api.signUp(), await api.signUp()];
  const server = await api.createServer(owner, member);
  const memberSocket = await Client.connect(two, member);

  await api.request(owner, "DELETE", `/api/servers/${server.id}`);
  expect(await memberSocket.next("SERVER_DELETED")).toEqual({ serverId: server.id });
});

test("the API keeps working while Redis is down", async () => {
  const offline = await startApi({ REDIS_URL: "redis://localhost:1" });
  const server = await offline.createServer(await offline.signUp(), await offline.signUp());
  expect(server.id).toBeString();
});
