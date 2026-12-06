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
