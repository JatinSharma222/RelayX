import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";

import { Client, open, prepareDatabase, startApi, startGateway, stopAll, type Api, type Gateway } from "./cluster";

setDefaultTimeout(30_000);

let api: Api;
/** Rate limits are lifted here, except where a test starts its own. */
let gateway: Gateway;

beforeAll(async () => {
  await prepareDatabase();
  [api, gateway] = await Promise.all([startApi(), startGateway()]);
});

afterAll(stopAll);

/** Whether the gateway lets this connection open at all. */
const opens = (socket: WebSocket): Promise<boolean> =>
  new Promise((resolve) => {
    socket.addEventListener("open", () => resolve(true));
    socket.addEventListener("close", () => resolve(false));
  });

test("only signed-in users get a connection", async () => {
  const user = await api.signUp();
  const forged = user.token.slice(0, -4) + "AAAA";

  expect(await opens(open(gateway))).toBe(false);
  expect(await opens(open(gateway, "nonsense"))).toBe(false);
  expect(await opens(open(gateway, forged))).toBe(false);
  expect(await opens(open(gateway, user.token))).toBe(true);

  // Browsers are recognised by their cookie.
  const headers = (cookie: string) => ({ headers: { Cookie: cookie } }) as unknown as string[];
  expect(await opens(new WebSocket(gateway.url, headers(`a=%E0; relayx_access_token=${user.token}`)))).toBe(true);
  expect(await opens(new WebSocket(gateway.url, headers("relayx_access_token=%E0")))).toBe(false);
});

test("an oversized event is dropped, a long message isn't", async () => {
  const user = await api.signUp();
  const { channelId } = await api.createServer(user);
  const client = await Client.connect(gateway, user);

  const longest = "\u0001न".repeat(2_000); // 4,000 characters that take the most room as JSON
  client.say(channelId, longest);
  await client.hears(longest);

  client.say(channelId, "x".repeat(70_000));
  expect(await client.closed).toBe(1009);
});

test("a connection that floods is dropped", async () => {
  const strict = await startGateway({ WS_RATE_LIMIT_MULTIPLIER: "1" });
  const user = await api.signUp();

  // The odd bad event only gets an error…
  const junk = await Client.connect(strict, user);
  junk.socket.send("not json");
  expect((await junk.next("ERROR")).code).toBe("BAD_REQUEST");
  for (let i = 0; i < 30; i++) junk.socket.send("{}");
  expect(await junk.closed).toBe(1008);

  // …and neither does valid but far too much of it get through.
  const busy = await Client.connect(strict, user);
  for (let i = 0; i < 400; i++) busy.send({ type: "PRESENCE_SET", payload: { status: "ONLINE" } });
  expect(await busy.closed).toBe(1008);
});

test("a connection that stops reading is dropped without holding up the others", async () => {
  const fast = await startGateway({ WS_RATE_LIMIT_MULTIPLIER: "1000" });
  const [owner, slow] = [await api.signUp(), await api.signUp()];
  const { channelId } = await api.createServer(owner, slow);
  const ownerClient = await Client.connect(fast, owner);

  // A separate process that freezes as soon as it's connected, so nothing is read.
  const frozen = Bun.spawn(
    [
      "bun",
      "-e",
      `const ws = new WebSocket("${fast.url}", { headers: { Authorization: "Bearer ${slow.token}" } });
       ws.onmessage = () => Bun.sleepSync(60_000);`,
    ],
    { stdout: "ignore", stderr: "inherit" }
  );
  const isSlow = (status: string) => (payload: { userId: string; status: string }) =>
    payload.userId === slow.id && payload.status === status;

  try {
    await ownerClient.next("PRESENCE_UPDATE", isSlow("ONLINE"), 10_000);

    // The first 20 MB or so end up in the system's and the client's own buffers, so keep going.
    const text = "न".repeat(3_900);
    for (let batch = 0; batch < 25 && !ownerClient.received("PRESENCE_UPDATE", isSlow("OFFLINE")); batch++) {
      for (let i = 0; i < 200; i++) ownerClient.say(channelId, text);
      ownerClient.say(channelId, `end of batch ${batch}`);
      await ownerClient.next("MESSAGE_NEW", (payload) => payload.message.content === `end of batch ${batch}`, 15_000);
    }
    await ownerClient.next("PRESENCE_UPDATE", isSlow("OFFLINE"));
  } finally {
    frozen.kill("SIGKILL");
  }
});

test("one person can't open connections without end", async () => {
  const strict = await startGateway({ WS_RATE_LIMIT_MULTIPLIER: "1" });
  const user = await api.signUp();
  // In small groups: a busy machine turns connections away when too many arrive at once.
  const sockets: WebSocket[] = [];
  while (sockets.length < 100) {
    const group = Array.from({ length: 10 }, () => open(strict, user.token));
    expect((await Promise.all(group.map(opens))).filter(Boolean)).toHaveLength(10);
    sockets.push(...group);
  }
  expect(await opens(open(strict, user.token))).toBe(false);

  // Closing one makes room again.
  sockets[0]!.close();
  await Bun.sleep(200);
  expect(await opens(open(strict, user.token))).toBe(true);
});

test("searching and the API as a whole are rate limited", async () => {
  const limited = await startApi({ API_RATE_LIMITS: "on" });
  const [eager, other] = [await api.signUp(), await api.signUp()];
  const search = (user: typeof eager) => limited.request(user, "GET", "/api/search?q=hello");

  for (let i = 0; i < 120; i++) await search(eager);
  await expect(search(eager)).rejects.toThrow("429");
  await search(other);
  await limited.request(eager, "GET", "/api/servers");

  for (let i = 0; i < 1_100; i++) await limited.requestRaw(other, "GET", "/api/auth/me").catch(() => {});
  await expect(limited.request(other, "GET", "/api/servers")).rejects.toThrow("429");
});
