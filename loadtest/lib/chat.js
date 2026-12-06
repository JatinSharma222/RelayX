// One VU's chat session: connect, authenticate (cookie on upgrade), send a
// message every MSG_INTERVAL_MS, and measure what a real user would feel.
import http from "k6/http";
import { check } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";
import { clearInterval, setInterval, setTimeout } from "k6/timers";
import { WebSocket } from "k6/websockets";

import { AUTH_COOKIE, BASE_URL, MSG_INTERVAL_MS, SESSION_SECONDS, WS_URLS } from "./config.js";
import { authHeaders } from "./setup.js";

// Custom metrics (exported to Prometheus as k6_relayx_*).
const connectTime = new Trend("relayx_ws_connect_time", true);
const ackLatency = new Trend("relayx_msg_ack_latency", true);
const deliveryLatency = new Trend("relayx_msg_delivery_latency", true);
const messagesSent = new Counter("relayx_msgs_sent");
const messagesAcked = new Counter("relayx_msgs_acked");
const messagesReceived = new Counter("relayx_msgs_received");
const messagesUnacked = new Counter("relayx_msgs_unacked");
const serverErrors = new Counter("relayx_ws_server_errors");
const authSuccess = new Rate("relayx_ws_auth_success");

/** A bit of REST traffic per session, like a client opening the app. */
function browse(user, room) {
  const headers = authHeaders(user);
  http.get(`${BASE_URL}/api/conversations`, { headers, tags: { name: "GET /api/conversations" } });

  const historyUrl =
    room.type === "CHANNEL"
      ? `${BASE_URL}/api/channels/${room.id}/messages?limit=50`
      : `${BASE_URL}/api/conversations/${room.id}/messages?limit=50`;
  const res = http.get(historyUrl, { headers, tags: { name: `GET history (${room.type.toLowerCase()})` } });
  check(res, { "history 200": (r) => r.status === 200 });
}

/**
 * Runs one session and resolves when the socket closes.
 * @param user { id, token }
 * @param room { type: "CHANNEL" | "CONVERSATION", id }
 */
export function chatSession(user, room) {
  browse(user, room);

  const pending = new Map(); // clientTempId -> sent timestamp
  let sequence = 0;
  let sender = null;
  let authenticated = false;
  const openedAt = Date.now();

  const ws = new WebSocket(WS_URLS[(__VU - 1) % WS_URLS.length], null, {
    headers: { Cookie: `${AUTH_COOKIE}=${user.token}` },
    tags: { room_type: room.type },
  });

  function sendOne() {
    const clientTempId = `${user.id}-${__VU}-${__ITER}-${sequence++}`;
    pending.set(clientTempId, Date.now());
    messagesSent.add(1);
    ws.send(
      JSON.stringify({
        type: "MESSAGE_SEND",
        payload: {
          clientTempId,
          roomId: room.id,
          roomType: room.type,
          content: `load test message ${sequence} from VU ${__VU}`,
        },
      })
    );
  }

  ws.onmessage = (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }

    switch (message.type) {
      case "AUTH_SUCCESS": {
        authenticated = true;
        authSuccess.add(true);
        connectTime.add(Date.now() - openedAt);
        ws.send(JSON.stringify({ type: "ROOM_JOIN", payload: { roomId: room.id, roomType: room.type } }));
        // Spread VUs out so they don't all send on the same tick.
        setTimeout(() => {
          if (ws.readyState !== 1) return;
          sendOne();
          sender = setInterval(sendOne, MSG_INTERVAL_MS);
        }, Math.random() * MSG_INTERVAL_MS);
        break;
      }

      case "MESSAGE_ACK": {
        const sentAt = pending.get(message.payload.clientTempId);
        if (sentAt !== undefined) {
          ackLatency.add(Date.now() - sentAt);
          messagesAcked.add(1);
          pending.delete(message.payload.clientTempId);
        }
        break;
      }

      case "MESSAGE_NEW": {
        if (message.payload.message.senderId === user.id) break;
        messagesReceived.add(1);
        const createdAt = Date.parse(message.payload.message.createdAt);
        if (!Number.isNaN(createdAt)) deliveryLatency.add(Math.max(0, Date.now() - createdAt));
        break;
      }

      case "ERROR": {
        serverErrors.add(1, { code: message.payload.code });
        if (message.payload.code === "UNAUTHORIZED" && !authenticated) {
          authSuccess.add(false);
          ws.close();
        }
        break;
      }
    }
  };

  ws.onerror = () => {
    serverErrors.add(1, { code: "SOCKET_ERROR" });
  };

  ws.onclose = () => {
    if (sender) clearInterval(sender);
    messagesUnacked.add(pending.size);
  };

  // End the session after SESSION_SECONDS; the next iteration reconnects.
  setTimeout(() => {
    if (sender) clearInterval(sender);
    // Give in-flight messages a moment to be acknowledged before closing.
    setTimeout(() => ws.close(), 1000);
  }, SESSION_SECONDS * 1000);
}
