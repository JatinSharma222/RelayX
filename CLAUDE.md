# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview
RelayX is a distributed real-time messaging backend (Discord-style servers/channels + direct conversations). Bun workspaces monorepo; Bun is the runtime and package manager (`bun install`, `bun run`, `bunx`, `bun test`), but the apps use Node-ecosystem libraries (Express 5, `ws`, `redis`, postgres.js + Drizzle) — **do not migrate them to Bun-native APIs** (`Bun.serve`, `Bun.sql`, `Bun.redis`) unless asked.

## Commands
- Infra: `docker compose up -d` starts everything (Postgres 16, Redis 7 and the observability stack); `docker compose down` stops it all. Copy `.env.example` to `.env` and add `JWT_SECRET` (shared by server and ws). App scripts load the root `.env` via `--env-file=../../.env`.
- HTTP API: `bun run dev:server` (port `SERVER_PORT`, default 3000)
- WebSocket gateway: `bun run dev:ws` (port `WS_PORT`, default 8080)
- DB (Drizzle): `bun run db:generate` after editing `packages/database/src/schema.ts`, then `bun run db:migrate`. `db:push` / `db:studio` also available.
- Type-check: `bunx tsc --noEmit -p .` (backend + packages) and `bunx tsc --noEmit -p apps/web` (web has its own tsconfig with the `@/` alias). No lint config exists.
- Tests: none yet; use `bun test` (`bun test path/to/file.test.ts` for one file).
- Web: `bun run dev:web` (Vite on :5173). Its dev proxy maps `/api` → server and `/ws` → gateway so the auth cookie is same-origin; production needs the same reverse-proxy layout. `bun run --filter @app/web build` for a production build.

## Layout
- `apps/web` — React 19 + Vite + Tailwind v4 + shadcn/ui (radix base, `components.json`). Add components with `bunx --bun shadcn@latest add <name>` from `apps/web`; generated files live in `src/components/ui/` — prefer composing them over hand-rolling primitives. The look is monochrome (black/white/graphite; colour only for links, presence and destructive actions): a slim icon rail on a dark frame, a large rounded content panel, pill controls (shadcn `button`/`input` were edited to be pills), black/white primary buttons and own-message bubbles, frosted overlays. Tokens are shadcn CSS variables plus RelayX ones (`chrome`, `rail`, `list`, `pill`, `link`, `own-message`, `their-message`) in `src/index.css`; appearance follows the system (`.dark` on `<html>`, set pre-paint in `index.html`). Font is the Apple system stack (SF Pro) with Inter as fallback — SF Pro can't be self-hosted. Layout: `Rail` → panel [`ListColumn` | content]; routes `/`, `/c/:conversationId`, `/s/:serverId/:channelId`. `src/realtime/` holds the framework-free WS client, `src/state/` zustand stores for live state, React Query for HTTP data.
- `apps/server` — Express 5 REST API (`/api/auth`, `/api/users`, `/api/conversations`, `/api/servers`, `/api/channels`, `/health`, `/metrics`). Layering: `routes/` → `controllers/` (request parsing, HTTP responses) → `services/` (Drizzle queries). Auth is a JWT (HS256, 7d) in the httpOnly cookie `relayx_access_token`; the `authenticate` middleware sets `req.userId` on `AuthenticatedRequest`. Zod errors are mapped to 400 by `middleware/error.middleware.ts`. JSON responses use `{ success, message, ... }`.
- `apps/ws` — WebSocket gateway built on `ws`. `gateway/websocket-gateway.ts` is the single orchestrator: parses every client frame with `ClientWsEventSchema`, requires an `AUTH` event first, then dispatches by `type` (ROOM_JOIN/LEAVE, MESSAGE_SEND, HISTORY_REQUEST, TYPING_UPDATE, PRESENCE_SET). State lives in in-memory managers (`managers/`: connections, rooms, presence, typing, rate limits); DB access is in `services/`.
- `packages/database` (`@repo/database`) — Drizzle schema (`src/schema.ts`), `db` client (postgres.js), migrations in `drizzle/`.
- `packages/observability` (`@repo/observability`) — server-only: `createLogger(service)` (pino → `logs/<service>.log` JSON for Loki + pretty stdout) and `createMetrics(service)` (prom-client registry with process metrics). Keep it out of `@repo/shared`, which the browser bundles.
- `packages/shared` (`@repo/shared`) — Zod schemas + TS types shared by both apps: WS client/server event unions (`types/websocket.ts`), Redis event schema, `ErrorCodes`, `Limits`.

## Key architecture points
- **Horizontal fan-out via Redis pub/sub**: after persisting a message, the gateway publishes a `RedisRoomEvent` on channel `relayx:room-events`; every gateway instance subscribes and broadcasts `MESSAGE_NEW` to its local room members. The sender gets a direct `MESSAGE_ACK`. Presence and typing are **not** routed through Redis — they are per-instance only.
- **Servers/channels** HTTP API lives in `apps/server/src/services/server.service.ts` (create/join by 8-char invite code/leave, members, channels; non-members get 404). On auth the gateway also joins sockets to all their channel rooms.
- **Rooms** are keyed `channel:<id>` or `conversation:<id>` (`RoomType` is `CHANNEL` | `CONVERSATION`). Every room-scoped event re-checks access via `RoomAuthorizationService`. HTTP services throw `HttpError(status, message)` (`apps/server/src/utils/http-error.ts`) for expected failures.
- **Idempotent sends**: messages carry a client-generated `clientTempId`; `MessageService.createMessage` returns `isDuplicate` and duplicates are acked but not re-broadcast.
- **Messages** belong to exactly one of `channelId` / `conversationId` (DB check constraint). Direct conversations are a user pair with a check constraint preventing self-pairing.
- IDs are cuid2 (`@paralleldrive/cuid2` `createId()`), stored as `text`.
- **WS auth**: browsers are authenticated from the `relayx_access_token` cookie on the upgrade request (`AUTH_SUCCESS` is sent automatically); non-browser clients can still send an `AUTH` event with the JWT. After auth the gateway joins the socket to all of the user's DM rooms and sends a `PRESENCE_SNAPSHOT`. Conversation Redis events carry `participantIds` so new DMs reach sockets that haven't joined yet.
- When adding a WS event: add its Zod schema to the client/server unions in `packages/shared/src/types/websocket.ts`, add a branch in `WebSocketGateway.handleMessage`, and add an entry to the gateway's `rateLimits` if user-triggerable.
- `apps/server`'s conversation controller imports `MessageService` from `apps/ws` via a relative path — a cross-app coupling to be aware of when changing that service.

## Observability & load testing
- The observability stack starts with `docker compose up -d`: Prometheus :9090, Loki :3100 + Alloy, Grafana **:3001** (no login; home = "RelayX · Live system"), Postgres/Redis exporters. Apps still run on the host; Prometheus scrapes them via `host.docker.internal` every 5s (`observability/prometheus/prometheus.yml`).
- Metrics: API at `:3000/metrics`, gateway at `:${WS_METRICS_PORT:-9091}/metrics`. Everything is prefixed `relayx_` (`relayx_http_*`, `relayx_ws_*`). Define new metrics in `apps/server/src/observability.ts` / `apps/ws/src/observability.ts`; keep labels low-cardinality (route *templates*, event types, error codes — never ids).
- Logs: use the app's `logger` (never `console.*`); per-request/per-connection detail at `debug`, failures at `error` with `{ err }`. Only `service` and `level` become Loki labels.
- Load tests (k6 in Docker, profile `loadtest`): `bun run loadtest:smoke`, `loadtest:channel` (fan-out, cost ∝ VUs²), `loadtest:dm` (linear). Tune with `-- -e VUS=200 -e DURATION=5m -e MSG_INTERVAL=1000 -e SESSION_SECONDS=30`. Results stream to Prometheus (dashboard "RelayX · Load test"). The default gateway rate limit (10 msgs/10s/user) caps send rate — start the gateway with `WS_RATE_LIMIT_MULTIPLIER=100` for stress tests.
- Multiple gateway instances: `bun run dev:ws:cluster [N]` (default 4; `scripts/ws-cluster.sh`) runs WS on 8080.. and metrics on 9091.. (Prometheus already scrapes 9091–9094), refusing to start if a port is taken — Bun lets two processes bind the same port. Stop `dev:ws` first. Point k6 at them with `-e GATEWAYS=4` (or `-e WS_URLS=…`); VUs are spread round-robin, so DM partners sit on different instances and go through Redis.
- Dashboards are provisioned JSON in `observability/grafana/dashboards/` (edits in the UI are allowed but not saved to disk — export and replace the file to keep them).
- k6 is pinned to 2.4.0, whose `experimental-prometheus-rw` output is deprecated for k6 v3; switch to the OpenTelemetry output when upgrading.
