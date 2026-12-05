// Smoke test: a handful of users chatting in one channel for 30s.
// Proves the whole path works (auth → WS → persist → Redis → fan-out) before a real run.
//   bun run loadtest:smoke
import { chatSession } from "./lib/chat.js";
import { createSharedChannel, createUsers, runId } from "./lib/setup.js";

const VUS = Number(__ENV.VUS || 5);

export const options = {
  setupTimeout: "2m",
  tags: { testid: __ENV.TESTID || "smoke" },
  scenarios: {
    smoke: {
      executor: "constant-vus",
      vus: VUS,
      duration: __ENV.DURATION || "30s",
      gracefulStop: "5s",
    },
  },
  thresholds: {
    checks: ["rate>0.99"],
    relayx_ws_auth_success: ["rate>0.99"],
    relayx_msg_ack_latency: ["p(95)<1000"],
  },
};

export function setup() {
  const users = createUsers(VUS, runId());
  const { channelId } = createSharedChannel(users, "Smoke Test");
  return { users, channelId };
}

export default function (data) {
  const user = data.users[(__VU - 1) % data.users.length];
  chatSession(user, { type: "CHANNEL", id: data.channelId });
}
