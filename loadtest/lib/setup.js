// One-time test fixtures, created in k6's setup(): users (signup is
// expensive — argon2 — so it never runs per iteration), a shared server
// channel, and DM pairs.
import http from "k6/http";
import { check, fail } from "k6";

import { AUTH_COOKIE, BASE_URL, PASSWORD } from "./config.js";

const JSON_HEADERS = { "Content-Type": "application/json" };
const BATCH = 20;

export function authHeaders(user) {
  return { Cookie: `${AUTH_COOKIE}=${user.token}`, "Content-Type": "application/json" };
}

/** Unique per run so repeated runs never collide on usernames. */
export function runId() {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}

/** Sign up and log in `count` users; returns [{ id, username, token }]. */
export function createUsers(count, prefix) {
  const users = [];

  for (let start = 0; start < count; start += BATCH) {
    const indexes = [];
    for (let i = start; i < Math.min(start + BATCH, count); i++) indexes.push(i);

    const signups = http.batch(
      indexes.map((i) => {
        const username = `lt_${prefix}_${i}`;
        return [
          "POST",
          `${BASE_URL}/api/auth/signup`,
          JSON.stringify({ username, email: `${username}@loadtest.invalid`, password: PASSWORD }),
          { headers: JSON_HEADERS, tags: { name: "setup:signup" } },
        ];
      })
    );
    signups.forEach((res) => check(res, { "setup: signup 201": (r) => r.status === 201 }));

    const logins = http.batch(
      indexes.map((i) => [
        "POST",
        `${BASE_URL}/api/auth/login`,
        JSON.stringify({ emailOrUsername: `lt_${prefix}_${i}`, password: PASSWORD }),
        { headers: JSON_HEADERS, tags: { name: "setup:login" } },
      ])
    );

    logins.forEach((res, k) => {
      const cookie = res.cookies[AUTH_COOKIE];
      if (res.status !== 200 || !cookie || !cookie[0]) {
        fail(`login failed for lt_${prefix}_${indexes[k]}: HTTP ${res.status} ${res.body}`);
      }
      users.push({ id: res.json("user.id"), username: `lt_${prefix}_${indexes[k]}`, token: cookie[0].value });
    });
  }

  return users;
}

/** users[0] creates a server; everyone joins. Returns the #general channel id. */
export function createSharedChannel(users, name) {
  const owner = users[0];

  const created = http.post(`${BASE_URL}/api/servers`, JSON.stringify({ name }), {
    headers: authHeaders(owner),
    tags: { name: "setup:create-server" },
  });
  if (created.status !== 201) fail(`create server failed: HTTP ${created.status} ${created.body}`);

  const serverId = created.json("data.id");
  const channelId = created.json("data.channels.0.id");
  const inviteCode = http
    .get(`${BASE_URL}/api/servers/${serverId}`, { headers: authHeaders(owner), tags: { name: "setup:get-server" } })
    .json("data.inviteCode");

  for (let start = 1; start < users.length; start += BATCH) {
    const joins = http.batch(
      users.slice(start, start + BATCH).map((user) => [
        "POST",
        `${BASE_URL}/api/servers/join`,
        JSON.stringify({ inviteCode }),
        { headers: authHeaders(user), tags: { name: "setup:join-server" } },
      ])
    );
    joins.forEach((res) => check(res, { "setup: join server": (r) => r.status === 201 || r.status === 200 }));
  }

  return { serverId, channelId };
}

/** Pairs users (0,1), (2,3), … into DMs. Returns conversation id per user index. */
export function createDmPairs(users) {
  const conversationByUser = new Array(users.length);

  for (let i = 0; i + 1 < users.length; i += 2) {
    const res = http.post(
      `${BASE_URL}/api/conversations`,
      JSON.stringify({ targetUserId: users[i + 1].id }),
      { headers: authHeaders(users[i]), tags: { name: "setup:create-dm" } }
    );
    check(res, { "setup: create DM": (r) => r.status === 201 || r.status === 200 });
    const conversationId = res.json("conversation.id");
    conversationByUser[i] = conversationId;
    conversationByUser[i + 1] = conversationId;
  }

  return conversationByUser;
}
