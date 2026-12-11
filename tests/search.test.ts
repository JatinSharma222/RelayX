import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";

import { Client, prepareDatabase, startApi, startGateway, stopAll, type Api, type Gateway, type User } from "./cluster";

setDefaultTimeout(30_000);

let api: Api;
let gateway: Gateway;

beforeAll(async () => {
  await prepareDatabase();
  [api, gateway] = await Promise.all([startApi(), startGateway()]);
});

afterAll(stopAll);

async function setUp() {
  const [alice, bob] = [await api.signUp(), await api.signUp()];
  const server = await api.createServer(alice, bob);
  const sockets = { alice: await Client.connect(gateway, alice), bob: await Client.connect(gateway, bob) };
  const post = async (who: keyof typeof sockets, content: string, replyToId?: string): Promise<string> => {
    sockets[who].say(server.channelId, content, replyToId);
    return (await sockets[who].hears(content)).message.id;
  };
  return { alice, bob, server, sockets, post };
}

const search = (user: User, query: string, before = "") =>
  api.request(user, "GET", `/api/search?q=${encodeURIComponent(query)}${before && `&before=${before}`}`);
const found = async (user: User, query: string): Promise<string[]> =>
  (await search(user, query)).items.map((item: { message: { content: string } }) => item.message.content);

test("finds messages by whole or partial words, newest first", async () => {
  const { alice, post } = await setUp();
  await post("alice", "Deploying the Rocket on Friday");
  await post("bob", "rocket fuel is low");
  await post("bob", "nothing to see");

  expect(await found(alice, "rocket")).toEqual(["rocket fuel is low", "Deploying the Rocket on Friday"]);
  expect(await found(alice, "FRI dep")).toEqual(["Deploying the Rocket on Friday"]);
  expect(await found(alice, "rocket missing")).toEqual([]);
  expect(await found(alice, "ocket")).toEqual([]);
});

test("copes with punctuation, other alphabets and empty searches", async () => {
  const { alice, post } = await setUp();
  const messages = ["uptime is 99.5% on step-two", "see https://example.com/docs", "नमस्ते दुनिया", "don't `rm -rf` it", "Crème brûlée"];
  for (const message of messages) await post("alice", message);

  expect(await found(alice, "99.5%")).toEqual([messages[0]!]);
  expect(await found(alice, "step-two")).toEqual([messages[0]!]);
  expect(await found(alice, "example.com")).toEqual([messages[1]!]);
  expect(await found(alice, "नमस्ते")).toEqual([messages[2]!]);
  expect(await found(alice, "don't rm")).toEqual([messages[3]!]);
  expect(await found(alice, "crème")).toEqual([messages[4]!]);

  // Nothing here may reach Postgres as query syntax.
  for (const odd of ["", "   ", "!!!", "' | ' & (", "a:* | b", "\\", "from:", "👍"]) await search(alice, odd);
  expect(await found(alice, "👍")).toEqual([]);
  await expect(api.request(alice, "GET", "/api/search")).rejects.toThrow("400");
  await expect(search(alice, "x", "nonsense")).rejects.toThrow("400");
});

test("only searches rooms you can see", async () => {
  const { alice, bob, server, post } = await setUp();
  const outsider = await api.signUp();
  await post("alice", "the secret handshake");

  expect(await found(bob, "handshake")).toHaveLength(1);
  expect(await found(outsider, "handshake")).toEqual([]);
  await api.request(bob, "POST", `/api/servers/${server.id}/leave`);
  expect(await found(bob, "handshake")).toEqual([]);
});

test("filters by sender and room", async () => {
  const { alice, bob, server, sockets, post } = await setUp();
  const channel = await api.request(alice, "POST", `/api/servers/${server.id}/channels`, { name: "plans" });
  await sockets.alice.next("CHANNEL_CREATED");
  await post("alice", "budget from alice");
  await post("bob", "budget from bob");
  sockets.alice.say(channel.id, "budget in plans");
  await sockets.alice.hears("budget in plans");
  const { conversation } = await api.requestRaw(alice, "POST", "/api/conversations", { targetUserId: bob.id });
  sockets.alice.send({
    type: "MESSAGE_SEND",
    payload: { clientTempId: "dm", roomId: conversation.id, roomType: "CONVERSATION", content: "budget in private" },
  });
  await sockets.bob.hears("budget in private");

  expect(await found(alice, `budget from:@${bob.username}`)).toEqual(["budget from bob"]);
  expect(await found(bob, "from:me")).toEqual(["budget from bob"]);
  expect(await found(alice, "budget in:#plans")).toEqual(["budget in plans"]);
  expect(await found(alice, `budget in:@${bob.username}`)).toEqual(["budget in private"]);
  expect(await found(alice, "budget in:nowhere")).toEqual([]);
});

test("follows edits and deletes, and says which thread a reply is in", async () => {
  const { alice, sockets, post } = await setUp();
  const root = await post("alice", "original wording");
  await post("bob", "wording in a reply", root);

  const [reply] = (await search(alice, "wording reply")).items;
  expect(reply.message.threadRootId).toBe(root);

  sockets.alice.send({ type: "MESSAGE_EDIT", payload: { messageId: root, content: "changed text" } });
  await sockets.bob.next("MESSAGE_UPDATED");
  expect(await found(alice, "original")).toEqual([]);
  expect(await found(alice, "changed")).toEqual(["changed text"]);

  sockets.alice.send({ type: "MESSAGE_DELETE", payload: { messageId: root } });
  await sockets.bob.next("MESSAGE_DELETED");
  expect(await found(alice, "changed")).toEqual([]);
});

test("results and history around a message page without gaps or repeats", async () => {
  const { alice, server, post } = await setUp();
  const ids: string[] = [];
  for (let i = 0; i < 60; i++) ids.push(await post("alice", `page ${i}`));

  const collected: string[] = [];
  for (let before: string | null = ""; before !== null; ) {
    const page: { items: { message: { id: string } }[]; nextCursor: string | null } = await search(alice, "page", before);
    collected.push(...page.items.map((item) => item.message.id));
    before = page.nextCursor;
  }
  expect(collected).toEqual([...ids].reverse());

  const history = (query: string) => api.request(alice, "GET", `/api/channels/${server.channelId}/messages?limit=10&${query}`);
  const idsOf = (page: { messages: { id: string }[] }) => page.messages.map((message) => message.id);

  const around = await history(`around=${ids[30]}`);
  expect(idsOf(around)).toEqual(ids.slice(25, 36));
  expect([around.hasMore, around.hasNewer]).toEqual([true, true]);
  const newer = await history(`after=${around.newerCursor}`);
  expect(idsOf(newer)).toEqual(ids.slice(36, 46));
  expect(newer.hasNewer).toBe(true);
  const older = await history(`before=${around.nextCursor}`);
  expect(idsOf(older)).toEqual(ids.slice(15, 25));
  const end = await history(`after=${ids[55]}`);
  expect([idsOf(end), end.hasNewer]).toEqual([ids.slice(56), false]);
  expect((await history("")).hasNewer).toBe(false);

  await expect(history("around=nope")).rejects.toThrow("404");
  await expect(history(`around=${ids[1]}&before=${ids[2]}`)).rejects.toThrow("400");
});
