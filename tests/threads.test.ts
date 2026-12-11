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

async function setUp() {
  const [alice, bob] = [await api.signUp(), await api.signUp()];
  const server = await api.createServer(alice, bob);
  return {
    alice,
    bob,
    server,
    aliceSocket: await Client.connect(one, alice),
    bobSocket: await Client.connect(two, bob),
  };
}

/** Sends a message and resolves to its id once the sender has it. */
async function post(socket: Client, channelId: string, content: string, replyToId?: string): Promise<string> {
  socket.say(channelId, content, replyToId);
  return (await socket.hears(content)).message.id;
}

const history = (user: User, channelId: string, query = "") =>
  api.request(user, "GET", `/api/channels/${channelId}/messages${query}`);
const thread = (user: User, channelId: string, rootId: string, query = "") =>
  api.request(user, "GET", `/api/rooms/CHANNEL/${channelId}/threads/${rootId}${query}`);

test("replies, and replies to replies, belong to the first message's thread", async () => {
  const { alice, bob, server, aliceSocket, bobSocket } = await setUp();
  const root = await post(aliceSocket, server.channelId, "root");
  const reply = await post(bobSocket, server.channelId, "reply", root);
  await post(aliceSocket, server.channelId, "nested", reply);

  // Everyone gets the thread's up-to-date count with each reply.
  const { message, thread: live } = await bobSocket.hears("nested");
  expect(message.threadRootId).toBe(root);
  expect(live).toMatchObject({ count: 2, senderIds: [bob.id, alice.id] });

  const { root: first, messages } = await thread(bob, server.channelId, root);
  expect(first).toMatchObject({ id: root, thread: live });
  expect(messages.map((m: { content: string }) => m.content)).toEqual(["reply", "nested"]);
});

test("counts are right when the replies aren't on the loaded page", async () => {
  const { alice, server, aliceSocket, bobSocket } = await setUp();
  const root = await post(aliceSocket, server.channelId, "old root");
  for (let i = 0; i < 5; i++) await post(bobSocket, server.channelId, `r${i}`, root);

  const newest = await history(alice, server.channelId, "?limit=5");
  const older = await history(alice, server.channelId, `?limit=5&before=${newest.nextCursor}`);
  expect(older.messages).toHaveLength(1);
  expect(older.messages[0].thread.count).toBe(5);
});

test("deleting replies updates the thread for everyone", async () => {
  const { bob, server, aliceSocket, bobSocket } = await setUp();
  const root = await post(aliceSocket, server.channelId, "root");
  const replies = [
    await post(bobSocket, server.channelId, "first", root),
    await post(bobSocket, server.channelId, "second", root),
  ];

  bobSocket.send({ type: "MESSAGE_DELETE", payload: { messageId: replies[1]! } });
  const deleted = await aliceSocket.next("MESSAGE_DELETED", (payload) => payload.messageId === replies[1]);
  expect(deleted).toMatchObject({ threadRootId: root, thread: { count: 1 } });

  bobSocket.send({ type: "MESSAGE_DELETE", payload: { messageId: replies[0]! } });
  expect((await aliceSocket.next("MESSAGE_DELETED", (payload) => payload.messageId === replies[0])).thread).toBeNull();
  expect((await thread(bob, server.channelId, root)).root.thread).toBeNull();
});

test("a thread outlives its first message", async () => {
  const { bob, server, aliceSocket, bobSocket } = await setUp();
  const root = await post(aliceSocket, server.channelId, "root");
  await post(bobSocket, server.channelId, "reply", root);
  aliceSocket.send({ type: "MESSAGE_DELETE", payload: { messageId: root } });
  await bobSocket.next("MESSAGE_DELETED");

  const { root: first, messages } = await thread(bob, server.channelId, root);
  expect(first).toBeNull();
  expect(messages).toHaveLength(1);
});

test("the threads page lists only threads you're part of, latest reply first", async () => {
  const { alice, bob, server, aliceSocket, bobSocket } = await setUp();
  const carol = await api.signUp();
  await api.request(carol, "POST", "/api/servers/join", { inviteCode: server.inviteCode });

  const older = await post(aliceSocket, server.channelId, "alice starts");
  const newer = await post(bobSocket, server.channelId, "bob starts");
  await post(bobSocket, server.channelId, "to older", older);
  await post(bobSocket, server.channelId, "to newer", newer);
  await post(bobSocket, server.channelId, `one for @${carol.username}`, newer);
  await post(aliceSocket, server.channelId, "no replies");

  const roots = async (user: User) =>
    (await api.request(user, "GET", "/api/threads")).items.map((item: { root: { id: string } }) => item.root.id);
  expect(await roots(alice)).toEqual([older]); // started it
  expect(await roots(bob)).toEqual([newer, older]); // replied
  expect(await roots(carol)).toEqual([newer]); // mentioned

  const [item] = (await api.request(carol, "GET", "/api/threads")).items;
  expect(item).toMatchObject({
    room: { type: "CHANNEL", id: server.channelId, serverId: server.id },
    root: { content: "bob starts", sender: { username: bob.username } },
    thread: { count: 2 },
    latestReplies: [{ content: "to newer" }, { content: `one for @${carol.username}` }],
  });

  // Nothing from servers you're no longer in.
  await api.request(carol, "POST", `/api/servers/${server.id}/leave`);
  expect(await roots(carol)).toEqual([]);
  await expect(thread(carol, server.channelId, newer)).rejects.toThrow("404");
});

test("the threads page and long threads are paged without gaps", async () => {
  const { alice, server, aliceSocket } = await setUp();
  const started: string[] = [];
  for (let i = 0; i < 23; i++) {
    const root = await post(aliceSocket, server.channelId, `t${i}`);
    await post(aliceSocket, server.channelId, `t${i} reply`, root);
    started.unshift(root);
  }
  const first = await api.request(alice, "GET", "/api/threads");
  const second = await api.request(alice, "GET", `/api/threads?before=${first.nextCursor}`);
  expect([...first.items, ...second.items].map((item) => item.root.id)).toEqual(started);
  expect(second.nextCursor).toBeNull();

  const root = started[0]!;
  for (let i = 0; i < 54; i++) await post(aliceSocket, server.channelId, `long ${i}`, root);
  const latest = await thread(alice, server.channelId, root);
  expect([latest.messages.length, latest.hasMore, latest.root.thread.count]).toEqual([50, true, 55]);
  const rest = await thread(alice, server.channelId, root, `?before=${latest.nextCursor}`);
  expect([rest.messages.length, rest.hasMore]).toEqual([5, false]);
});
