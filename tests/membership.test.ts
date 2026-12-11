import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";

import { Client, prepareDatabase, startApi, startGateway, stopAll, type Api, type Gateway, type User } from "./cluster";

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

test("kicking removes someone at once and replaces the invite code", async () => {
  const [owner, member] = [await api.signUp(), await api.signUp()];
  const server = await api.createServer(owner, member);
  const ownerSocket = await Client.connect(one, owner);
  const memberSocket = await Client.connect(two, member);
  memberSocket.say(server.channelId, "mine");
  const { message } = await ownerSocket.hears("mine");

  await api.request(owner, "DELETE", `/api/servers/${server.id}/members/${member.id}?resetInvite=true`);
  expect(await memberSocket.next("MEMBER_REMOVED")).toEqual({ serverId: server.id, userId: member.id, kicked: true });
  await Bun.sleep(200);

  ownerSocket.say(server.channelId, "they're gone");
  await ownerSocket.hears("they're gone");
  await Bun.sleep(200);
  expect(memberSocket.heard("they're gone")).toBe(false);

  // Nor can they rewrite what they said.
  memberSocket.send({ type: "MESSAGE_EDIT", payload: { messageId: message.id, content: "changed" } });
  expect((await memberSocket.next("ERROR")).code).toBe("NOT_FOUND");
  const history = await api.request(owner, "GET", `/api/channels/${server.channelId}/messages`);
  expect(history.messages[0].content).toBe("mine");

  const rejoin = api.request(member, "POST", "/api/servers/join", { inviteCode: server.inviteCode });
  await expect(rejoin).rejects.toThrow("404");
  const { inviteCode } = await api.request(owner, "GET", `/api/servers/${server.id}`);
  await api.request(member, "POST", "/api/servers/join", { inviteCode });
});

test("each role can only do what it's allowed to", async () => {
  const [owner, admin, otherAdmin, member] = [
    await api.signUp(),
    await api.signUp(),
    await api.signUp(),
    await api.signUp(),
  ];
  const server = await api.createServer(owner, admin, otherAdmin, member);
  const base = `/api/servers/${server.id}`;
  const kick = (by: User, target: User) => api.request(by, "DELETE", `${base}/members/${target.id}`);
  const setRole = (by: User, target: User, role: string) =>
    api.request(by, "PATCH", `${base}/members/${target.id}`, { role });

  for (const target of [admin, otherAdmin]) await setRole(owner, target, "ADMIN");

  // Members manage nothing.
  await expect(kick(member, admin)).rejects.toThrow("403");
  await expect(setRole(member, member, "ADMIN")).rejects.toThrow("403");
  await expect(api.request(member, "POST", `${base}/invite/reset`)).rejects.toThrow("403");
  await expect(api.request(member, "PATCH", `${base}/channels/${server.channelId}`, { name: "x" })).rejects.toThrow("403");
  await expect(api.request(member, "POST", `${base}/transfer`, { userId: member.id })).rejects.toThrow("403");

  // Admins manage members and channels, but not each other, the owner or roles.
  await expect(kick(admin, otherAdmin)).rejects.toThrow("403");
  await expect(kick(admin, owner)).rejects.toThrow("403");
  await expect(setRole(admin, member, "ADMIN")).rejects.toThrow("403");
  await expect(api.request(admin, "POST", `${base}/transfer`, { userId: admin.id })).rejects.toThrow("403");
  await api.request(admin, "POST", `${base}/invite/reset`);
  await kick(admin, member);
  await expect(kick(admin, member)).rejects.toThrow("404");

  // Owners manage admins; their own role only changes by transfer.
  await expect(setRole(owner, owner, "MEMBER")).rejects.toThrow("400");
  await expect(setRole(owner, admin, "OWNER")).rejects.toThrow("400");
  await expect(kick(owner, owner)).rejects.toThrow("403");
  await setRole(owner, otherAdmin, "MEMBER");
  await kick(owner, admin);

  // Outsiders can't even tell the server exists.
  await expect(kick(member, owner)).rejects.toThrow("404");
});

test("transferring ownership swaps the roles and lets the old owner leave", async () => {
  const [owner, heir] = [await api.signUp(), await api.signUp()];
  const server = await api.createServer(owner, heir);
  const base = `/api/servers/${server.id}`;
  const heirSocket = await Client.connect(two, heir);

  await expect(api.request(owner, "POST", `${base}/leave`)).rejects.toThrow("400");
  const outsider = await api.signUp();
  await expect(api.request(owner, "POST", `${base}/transfer`, { userId: outsider.id })).rejects.toThrow("404");

  await api.request(owner, "POST", `${base}/transfer`, { userId: heir.id });
  await heirSocket.next("MEMBER_UPDATED", (payload) => payload.userId === heir.id && payload.role === "OWNER");
  await heirSocket.next("MEMBER_UPDATED", (payload) => payload.userId === owner.id && payload.role === "ADMIN");
  expect(await api.request(heir, "GET", base)).toMatchObject({ role: "OWNER", ownerId: heir.id });

  await api.request(owner, "POST", `${base}/leave`);
  const members = await api.request<{ id: string; role: string }[]>(heir, "GET", `${base}/members`);
  expect(members.map(({ id, role }) => ({ id, role }))).toEqual([{ id: heir.id, role: "OWNER" }]);
});

test("renaming a channel reaches other members", async () => {
  const [owner, member] = [await api.signUp(), await api.signUp()];
  const server = await api.createServer(owner, member);
  const memberSocket = await Client.connect(two, member);
  const channel = `/api/servers/${server.id}/channels/${server.channelId}`;
  await api.request(owner, "POST", `/api/servers/${server.id}/channels`, { name: "taken" });

  await api.request(owner, "PATCH", channel, { name: "Big News", topic: "Announcements" });
  expect((await memberSocket.next("CHANNEL_UPDATED")).channel).toMatchObject({ name: "big-news", topic: "Announcements" });

  // Each field can change on its own, and an empty topic clears it.
  expect(await api.request(owner, "PATCH", channel, { topic: "" })).toMatchObject({ name: "big-news", topic: null });
  await expect(api.request(owner, "PATCH", channel, { name: "taken" })).rejects.toThrow("409");
  await expect(api.request(owner, "PATCH", channel, {})).rejects.toThrow("400");
});

test("the API keeps working while Redis is down", async () => {
  const offline = await startApi({ REDIS_URL: "redis://localhost:1" });
  const server = await offline.createServer(await offline.signUp(), await offline.signUp());
  expect(server.id).toBeString();
});
