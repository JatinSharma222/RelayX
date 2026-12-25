# RelayX

A real-time chat backend with servers, channels, direct messages, threads, search, reactions and read receipts. It comes with a web client so you can try it out.

The interesting part is that it scales horizontally. You can run as many real-time gateways as you like, and two people connected to different gateways still see each other's messages instantly.

![RelayX architecture](docs/architecture.png)

## How a message gets delivered

1. Alice's browser keeps a live WebSocket connection open to one gateway.
2. When she sends a message, that gateway saves it to PostgreSQL first, so it's never lost, and confirms it back to her.
3. The gateway then publishes the message to Redis. Every gateway listens there, and each one passes it on to its own connected users in that room. That's how Bob, on another gateway, gets it.

Everything else (sign-in, servers, channels, history) goes through a normal HTTP API. The API also publishes to Redis when someone joins or leaves a server or a channel changes, so gateways update who receives what right away. Typing indicators and online status are shared between gateways through Redis too, but never saved to PostgreSQL.

A few details that matter:
- **No duplicate messages.** Each message carries an ID made by the client, so a retried send is never stored twice.
- **A Redis hiccup doesn't lose anything.** If a gateway loses Redis for a moment, it re-checks who belongs where when it's back and has its clients reload what they missed.
- **Access is checked on every action.** Each room action (send, edit, react, read) re-checks that the user is allowed in that room.
- **Signing out really signs you out.** Each sign-in is a session that can be ended, from any device, and its open connections close right away.
- **Only signed-in users can connect.** The gateway checks who you are before a live connection opens, and drops connections that send too much, too fast, or can't keep up.
- **Deleted messages keep their place.** A delete clears the text but keeps the row, so scrolling back through history still works.

## Run it locally

You need [Bun](https://bun.sh) and Docker.

```bash
bun install
cp .env.example .env          # then add a JWT_SECRET line (any long random string)
docker compose up -d          # Postgres, Redis and the monitoring stack
bun run db:migrate
bun run db:seed:demo          # a demo workspace with channels, DMs and threads
```

Then start these three, each in its own terminal:

```bash
bun run dev:server            # HTTP API on :3000
bun run dev:ws                # WebSocket gateway on :8080
bun run dev:web               # web app on http://localhost:5173
```

Open http://localhost:5173. The login form is already filled in with the demo account (`maya_chen` / `demo-password`), so just press **Sign in**. To see a message arrive live, open a second browser window and sign in there as another demo user, for example `leo_okafor`, which uses the same password.

## Try it with several gateways

```bash
bun run dev:ws:cluster 4      # four gateways on ports 8080–8083 (stop dev:ws first)
bun run loadtest:dm -- -e GATEWAYS=4
```

The load test spreads simulated users across the gateways, so most messages have to travel through Redis. You can watch it live in Grafana at http://localhost:3001: message rates, delivery latency, connections and logs. No login needed.

## Run the tests

```bash
bun test                      # needs Postgres and Redis running
```

These start the real API and several gateways on free ports, with their own database, and check that messages, membership changes, presence and typing cross between gateways, including when one crashes or loses its connection to Redis. GitHub Actions runs them on every push, and again before each deploy.

## Load test results

### Four gateways

Four gateway processes (`bun run dev:ws:cluster 4`), with simulated users spread across them so most messages travel through Redis. Each run was three minutes at full load plus ramp-up and ramp-down, on 9 December 2026, on the same MacBook as below. Each user sends about once a second.

| | Direct messages | Channel, 100 users | Channel, 200 users |
|---|---|---|---|
| Simulated users | 500, chatting in pairs | 100, all in one channel | 200, all in one channel |
| Messages sent | 111,928 (380/s) | 22,504 (80/s) | 45,085 (158/s) |
| Messages delivered | 110,502 (375/s) | 2,066,325 (7,305/s) | 8,335,609 (**29,140/s**, ~38,500/s at full load) |
| Send → confirmed, median / p95 | 2 ms / 5 ms | 3 ms / 8 ms | 3 ms / 9 ms |
| Saved → delivered, median / p95 | 1 ms / 3 ms | 3 ms / 6 ms | 3 ms / 8 ms |
| Failed connections | 31 of 3,882 (0.8%) | 3 of 776 (0.4%) | 4 of 1,552 (0.3%) |

- **Doubling a channel quadruples the work.** Going from 100 to 200 users doubled the messages sent and quadrupled the deliveries, because every message goes to everyone in the room.
- **The gateways were far from their limit.** At 200 users each gateway used about 22% of one CPU core, and event-loop lag p99 stayed around 3 ms.
- **The CPU spike before each run is test setup.** The API hashes every test user's password with argon2 when k6 signs them up. That briefly took it to about 350% CPU.

| 100 users in one channel | 200 users in one channel |
|---|---|
| ![Deliveries per second, 100 users](docs/loadtest/channel-100-throughput.png) | ![Deliveries per second, 200 users](docs/loadtest/channel-200-throughput.png) |

![CPU during the 200-user run](docs/loadtest/channel-200-cpu.png)

To reproduce:

```bash
ulimit -n 10240               # macOS allows 256 open sockets per shell by default
WS_RATE_LIMIT_MULTIPLIER=100 bun run dev:ws:cluster 4
bun run loadtest:dm -- -e GATEWAYS=4 -e VUS=500 -e DURATION=3m -e MSG_INTERVAL=1000
bun run loadtest:channel -- -e GATEWAYS=4 -e VUS=200 -e DURATION=3m -e MSG_INTERVAL=1000
```

### One gateway

One gateway, five minutes at full load plus ramp-up and ramp-down, in December 2026. Everything (API, gateway, Postgres, Redis and k6) ran on the same MacBook: Apple M4, 10 cores, 24 GB.

| | Direct messages | One busy channel |
|---|---|---|
| Simulated users | 500, chatting in pairs | 150, all in the same channel |
| Each user sends | every 0.5 s | every 1 s |
| Messages sent | 329,005 (783/s) | 50,380 (123/s) |
| Messages delivered | 318,702 (758/s) | 7,035,242 (**17,166/s**) |
| Send → confirmed, median / p95 | 4 ms / 19 ms | 4 ms / 19 ms |
| Saved → delivered, median / p95 | 2 ms / 6 ms | 4 ms / 9 ms |
| Failed connections | 191 of 5,799 (3.3%) | 24 of 1,743 (1.4%) |

Rates are averages over the whole run. Some notes on reading these:
- **This isn't the ceiling.** The gateway peaked at about 67% of one CPU core.
- **Fewer DMs delivered than sent is expected.** Users reconnect every 30 seconds, so a partner is sometimes offline. Those messages are saved and show up in history.
- **The failed connections timed out after 30 seconds** and never showed up in the gateway's connection count. Docker Desktop's networking between k6 and the host is the main suspect, but that isn't confirmed.

To reproduce, raise the per-user rate limit on the gateway, then run the tests one at a time:

```bash
WS_RATE_LIMIT_MULTIPLIER=100 bun run dev:ws
bun run loadtest:dm -- -e VUS=500 -e MSG_INTERVAL=500 -e DURATION=5m
bun run loadtest:channel -- -e VUS=150 -e MSG_INTERVAL=1000 -e DURATION=5m
```

## Project layout

```
apps/server      HTTP API: auth, servers, channels, history, read state
apps/ws          real-time gateway: messages, reactions, typing, presence
apps/web         web client
packages/database   database schema and migrations
packages/shared     message formats shared by all apps
observability/   Prometheus, Loki and Grafana config
loadtest/        k6 load test scripts
```
