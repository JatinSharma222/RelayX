import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";

import { Client, open, PASSWORD, prepareDatabase, startApi, startGateway, stopAll, type Api, type Gateway, type User } from "./cluster";

setDefaultTimeout(30_000);

const SESSION_ENDED = 4001;

let api: Api;
let one: Gateway;
let two: Gateway;

beforeAll(async () => {
  await prepareDatabase();
  [api, one, two] = await Promise.all([startApi(), startGateway(), startGateway()]);
});

afterAll(stopAll);

const signedIn = (user: User, through = api) =>
  through.requestRaw(user, "GET", "/api/auth/me").then(
    () => true,
    (error: Error) => {
      if (!error.message.includes("401")) throw error;
      return false;
    }
  );

const connects = (gateway: Gateway, user: User) =>
  new Promise<boolean>((resolve) => {
    const socket = open(gateway, user.token);
    socket.addEventListener("open", () => resolve(true));
    socket.addEventListener("close", () => resolve(false));
  });

test("signing out ends the token and its open connections, on every gateway", async () => {
  const phone = await api.signUp();
  const laptop = await api.signIn(phone);
  const tabs = [await Client.connect(one, phone), await Client.connect(two, phone)];
  const other = await Client.connect(one, laptop);

  await api.requestRaw(phone, "POST", "/api/auth/logout");

  for (const tab of tabs) expect(await tab.closed).toBe(SESSION_ENDED);
  expect(await signedIn(phone)).toBe(false);
  expect(await connects(one, phone)).toBe(false);

  // The other device carries on.
  expect(await signedIn(laptop)).toBe(true);
  expect(other.socket.readyState).toBe(WebSocket.OPEN);

  // Signing out twice, or with no session at all, is fine.
  await api.requestRaw(phone, "POST", "/api/auth/logout");
  await api.requestRaw(null, "POST", "/api/auth/logout");
});

test("lists devices and signs them out one by one or all at once", async () => {
  const here = await api.signUp();
  const phone = await api.signIn(here, "Phone");
  const tablet = await api.signIn(here, "Tablet");
  const stranger = await api.signUp();
  const phoneTab = await Client.connect(two, phone);

  type Device = { id: string; userAgent: string; current: boolean };
  const devices = (user: User) => api.request<Device[]>(user, "GET", "/api/auth/sessions");
  const list = await devices(here);
  expect(list.map((device) => device.userAgent).sort()).toEqual(["Phone", "Tablet", "test"]);
  expect(list[0]).toMatchObject({ userAgent: "test", current: true });

  const phoneId = list.find((device) => device.userAgent === "Phone")!.id;
  await expect(api.request(stranger, "DELETE", `/api/auth/sessions/${phoneId}`)).rejects.toThrow("404");
  await api.request(here, "DELETE", `/api/auth/sessions/${phoneId}`);
  expect(await phoneTab.closed).toBe(SESSION_ENDED);
  expect([await signedIn(phone), await signedIn(tablet)]).toEqual([false, true]);

  expect(await api.request(here, "DELETE", "/api/auth/sessions")).toEqual({ ended: 1 });
  expect([await signedIn(tablet), await signedIn(here), await signedIn(stranger)]).toEqual([false, true, true]);
  expect(await devices(here)).toHaveLength(1);
});

test("changing the password signs out the other devices and retires the old one", async () => {
  const here = await api.signUp();
  const elsewhere = await Client.connect(two, await api.signIn(here));
  const tab = await Client.connect(one, here);
  const change = (currentPassword: string, newPassword: string) =>
    api.requestRaw(here, "POST", "/api/auth/password", { currentPassword, newPassword });

  // Refusals don't count as being signed out (401), and change nothing.
  await expect(change("wrong-password", "brand-new-password")).rejects.toThrow("400");
  await expect(change(PASSWORD, "short")).rejects.toThrow("400");
  await expect(change(PASSWORD, PASSWORD)).rejects.toThrow("400");
  await expect(api.requestRaw(null, "POST", "/api/auth/password", {})).rejects.toThrow("401");
  expect(elsewhere.socket.readyState).toBe(WebSocket.OPEN);

  await change(PASSWORD, "brand-new-password");
  expect(await elsewhere.closed).toBe(SESSION_ENDED);
  expect(await signedIn(here)).toBe(true);
  expect(tab.socket.readyState).toBe(WebSocket.OPEN);

  await expect(api.signIn(here)).rejects.toThrow();
  expect(await signedIn(await api.signIn(here, "test", "brand-new-password"))).toBe(true);
});

test("guessing the current password is rate limited", async () => {
  const limited = await startApi({ API_RATE_LIMITS: "on" });
  const user = await api.signUp();
  const guess = () =>
    limited.requestRaw(user, "POST", "/api/auth/password", { currentPassword: "guess", newPassword: "long-enough" });
  for (let i = 0; i < 10; i++) await expect(guess()).rejects.toThrow("400");
  await expect(guess()).rejects.toThrow("429");
});

test("people sharing an account can't see or end each other's sessions", async () => {
  const visitor = await api.signUp();
  const another = await api.signIn(visitor, "Another visitor");
  const shared = await startApi({ SHARED_ACCOUNTS: `someone_else, ${visitor.username}` });

  expect(await shared.request(visitor, "GET", "/api/auth/sessions")).toHaveLength(1);
  const [theirs] = await shared.request(another, "GET", "/api/auth/sessions");
  await expect(shared.request(visitor, "DELETE", `/api/auth/sessions/${theirs.id}`)).rejects.toThrow("403");
  await expect(shared.request(visitor, "DELETE", "/api/auth/sessions")).rejects.toThrow("403");
  await expect(
    shared.requestRaw(visitor, "POST", "/api/auth/password", { currentPassword: PASSWORD, newPassword: "locked-out!" })
  ).rejects.toThrow("403");
  expect(await signedIn(another)).toBe(true);

  await shared.requestRaw(visitor, "POST", "/api/auth/logout");
  expect([await signedIn(visitor), await signedIn(another)]).toEqual([false, true]);
});

test("an open connection ends even if the gateway missed the announcement", async () => {
  const checking = await startGateway({ WS_SESSION_CHECK_MS: "300" });
  const offline = await startApi({ REDIS_URL: "redis://localhost:1" });
  const user = await api.signUp();
  const other = await Client.connect(checking, await api.signUp());
  const tab = await Client.connect(checking, user);

  await offline.requestRaw(user, "POST", "/api/auth/logout");
  expect(await tab.closed).toBe(SESSION_ENDED);
  expect(other.socket.readyState).toBe(WebSocket.OPEN);
});

test("a token without a session is worthless, however well signed", async () => {
  const user = await api.signUp();
  const { createHmac } = await import("node:crypto");
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ userId: user.id, exp: 4_000_000_000 })}`;
  const signature = createHmac("sha256", "integration-test-secret").update(body).digest("base64url");
  const old = { ...user, token: `${body}.${signature}` };

  expect(await signedIn(old)).toBe(false);
  expect(await connects(one, old)).toBe(false);
});
