// Fan-out stress: every VU is in the same #general channel, so each message is
// delivered to every connected user — total deliveries grow with VUS².
//   bun run loadtest:channel -- -e VUS=200 -e DURATION=5m -e MSG_INTERVAL=2000
import { chatSession } from "./lib/chat.js";
import { createSharedChannel, createUsers, runId } from "./lib/setup.js";

const VUS = Number(__ENV.VUS || 50);
const DURATION = __ENV.DURATION || "3m";

export const options = {
  setupTimeout: "10m",
  tags: { testid: __ENV.TESTID || "channel" },
  scenarios: {
    channel: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: __ENV.RAMP_UP || "1m", target: VUS },
        { duration: DURATION, target: VUS },
        { duration: __ENV.RAMP_DOWN || "30s", target: 0 },
      ],
      gracefulRampDown: "10s",
    },
  },
  thresholds: {
    relayx_ws_auth_success: ["rate>0.99"],
    relayx_msg_ack_latency: ["p(95)<1000"],
    relayx_msg_delivery_latency: ["p(95)<2000"],
  },
};

export function setup() {
  const users = createUsers(VUS, runId());
  const { channelId } = createSharedChannel(users, "Load Test");
  return { users, channelId };
}

export default function (data) {
  const user = data.users[(__VU - 1) % data.users.length];
  chatSession(user, { type: "CHANNEL", id: data.channelId });
}
