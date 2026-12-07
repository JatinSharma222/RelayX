# Production images (see deploy/README.md):
#   --target app   API, gateway, migrations and demo seed — chosen by command
#   --target web   Caddy serving the built web app and proxying /api and /ws

FROM oven/bun:1.3.11-slim AS manifests
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/ws/package.json apps/ws/
COPY packages/config/package.json packages/config/
COPY packages/database/package.json packages/database/
COPY packages/observability/package.json packages/observability/
COPY packages/shared/package.json packages/shared/

FROM manifests AS app
ENV NODE_ENV=production
RUN bun install --frozen-lockfile --production --filter @app/server --filter @app/ws \
  && rm -rf /root/.bun/install/cache
COPY tsconfig.json ./
COPY packages packages
COPY apps/server apps/server
COPY apps/ws apps/ws
USER bun
CMD ["bun", "apps/server/src/index.ts"]

FROM manifests AS web-build
RUN bun install --frozen-lockfile --filter @app/web
COPY tsconfig.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
# Fills in the public demo account (maya_chen) on the sign-in page.
ENV VITE_DEMO_LOGIN=true
RUN bun run --filter @app/web build

FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /app/apps/web/dist /srv
