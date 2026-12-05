# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview
RelayX is a distributed real-time messaging backend (Discord-style servers/channels + direct conversations). Bun workspaces monorepo; Bun is the runtime and package manager (`bun install`, `bun run`, `bunx`, `bun test`), but the apps use Node-ecosystem libraries (Express 5, `ws`, `redis`, postgres.js + Drizzle) — **do not migrate them to Bun-native APIs** (`Bun.serve`, `Bun.sql`, `Bun.redis`) unless asked.

## Commands
- Infra: `docker compose up -d` (Postgres 16 + Redis 7). Copy `.env.example` to `.env`; the HTTP server also needs `JWT_SECRET` (not in the example).
- HTTP API: `bun run dev:server` (port `SERVER_PORT`, default 3000)
- WebSocket gateway: `bun run dev:ws` (port `WS_PORT`, default 8080)
- DB (Drizzle): `bun run db:generate` after editing `packages/database/src/schema.ts`, then `bun run db:migrate`. `db:push` / `db:studio` also available.
- Type-check: `bunx tsc --noEmit -p .` (no lint config exists)
- Tests: none yet; use `bun test` (`bun test path/to/file.test.ts` for one file).
- `apps/web` is a placeholder (only a package.json with vite scripts).

## Layout
- `apps/server` — Express 5 REST API (`/api/auth`, `/api/users`, `/api/conversations`, `/health`). Layering: `routes/` → `controllers/` (request parsing, HTTP responses) → `services/` (Drizzle queries). Auth is a JWT (HS256, 15m) in the httpOnly cookie `relayx_access_token`; the `authenticate` middleware sets `req.userId` on `AuthenticatedRequest`. Zod errors are mapped to 400 by `middleware/error.middleware.ts`. JSON responses use `{ success, message, ... }`.
- `apps/ws` — WebSocket gateway built on `ws`. `gateway/websocket-gateway.ts` is the single orchestrator: parses every client frame with `ClientWsEventSchema`, requires an `AUTH` event first, then dispatches by `type` (ROOM_JOIN/LEAVE, MESSAGE_SEND, HISTORY_REQUEST, TYPING_UPDATE, PRESENCE_SET). State lives in in-memory managers (`managers/`: connections, rooms, presence, typing, rate limits); DB access is in `services/`.
- `packages/database` (`@repo/database`) — Drizzle schema (`src/schema.ts`), `db` client (postgres.js), migrations in `drizzle/`.
- `packages/shared` (`@repo/shared`) — Zod schemas + TS types shared by both apps: WS client/server event unions (`types/websocket.ts`), Redis event schema, `ErrorCodes`, `Limits`.

## Key architecture points
- **Horizontal fan-out via Redis pub/sub**: after persisting a message, the gateway publishes a `RedisRoomEvent` on channel `relayx:room-events`; every gateway instance subscribes and broadcasts `MESSAGE_NEW` to its local room members. The sender gets a direct `MESSAGE_ACK`. Presence and typing are **not** routed through Redis — they are per-instance only.
- **Rooms** are keyed `channel:<id>` or `conversation:<id>` (`RoomType` is `CHANNEL` | `CONVERSATION`). Every room-scoped event re-checks access via `RoomAuthorizationService`.
- **Idempotent sends**: messages carry a client-generated `clientTempId`; `MessageService.createMessage` returns `isDuplicate` and duplicates are acked but not re-broadcast.
- **Messages** belong to exactly one of `channelId` / `conversationId` (DB check constraint). Direct conversations are a user pair with a check constraint preventing self-pairing.
- IDs are cuid2 (`@paralleldrive/cuid2` `createId()`), stored as `text`.
- **WS auth is a stub**: `apps/ws/src/auth/auth-adapter.ts` maps hardcoded tokens (`dev-alice`, `dev-bob`, `dev-charlie`) to fake users; it does not verify the server's JWTs yet.
- When adding a WS event: add its Zod schema to the client/server unions in `packages/shared/src/types/websocket.ts`, add a branch in `WebSocketGateway.handleMessage`, and add an entry to the gateway's `rateLimits` if user-triggerable.
- `apps/server`'s conversation controller imports `MessageService` from `apps/ws` via a relative path — a cross-app coupling to be aware of when changing that service.
