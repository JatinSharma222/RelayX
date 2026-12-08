# RelayX

A real-time chat backend with servers, channels, direct messages, threads, reactions and read receipts. It comes with a web client so you can try it out.

The interesting part is that it scales horizontally. You can run as many real-time gateways as you like, and two people connected to different gateways still see each other's messages instantly.

![RelayX architecture](docs/architecture.png)

## How a message gets delivered

1. Alice's browser keeps a live WebSocket connection open to one gateway.
2. When she sends a message, that gateway saves it to PostgreSQL first, so it's never lost, and confirms it back to her.
3. The gateway then publishes the message to Redis. Every gateway listens there, and each one passes it on to its own connected users in that room. That's how Bob, on another gateway, gets it.

Everything else (sign-in, servers, channels, history) goes through a normal HTTP API. Typing indicators and online status stay on each gateway, because they don't need to be saved.

A few details that matter:
- **No duplicate messages.** Each message carries an ID made by the client, so a retried send is never stored twice.
- **Access is checked on every action.** Each room action (send, edit, react, read) re-checks that the user is allowed in that room.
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

## Load test results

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
