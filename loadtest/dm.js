// Direct messages: VUs are paired up and chat 1:1, so load grows linearly with VUS.
// Good for finding the connection/throughput ceiling without fan-out amplification.
//   bun run loadtest:dm -- -e VUS=500 -e DURATION=5m
import { chatSession } from "./lib/chat.js";
import { createDmPairs, createUsers, runId } from "./lib/setup.js";

// Round up to an even number so everyone has a partner.
const VUS = Math.ceil(Number(__ENV.VUS || 100) / 2) * 2;
const DURATION = __ENV.DURATION || "3m";

export const options = {
  setupTimeout: "10m",
  tags: { testid: __ENV.TESTID || "dm" },
  scenarios: {
    dm: {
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
    relayx_msg_delivery_latency: ["p(95)<1000"],
  },
};

export function setup() {
  const users = createUsers(VUS, runId());
  const conversations = createDmPairs(users);
  return { users, conversations };
}

export default function (data) {
  const index = (__VU - 1) % data.users.length;
  chatSession(data.users[index], { type: "CONVERSATION", id: data.conversations[index] });
}
