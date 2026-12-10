# The app on a server of its own (a VPS, through Coolify or plain Docker).
#
#   docker build -t prod-planner .
#   docker run -p 3000:3000 --env-file .env -v uploads:/app/uploads prod-planner
#
# Needs at runtime: DATABASE_URL, DIRECT_URL, APP_URL (https://the.domain),
# AI_SECRET, AUTOMATIONS_TICK_SECRET, TRUST_PROXY=1 behind a proxy.
# The files people attach are kept under /app/uploads — mount a volume there.

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY . .
# the version open pages compare with the server's to pick up a new deploy
# (next.config.ts → components/UpdateNotice.tsx); the deploy passes the commit
ARG APP_VERSION=""
ENV APP_VERSION=$APP_VERSION
# the build does not touch the database: migrations run when the container starts
RUN npm ci && npx prisma generate && npx next build \
  && npx esbuild scripts/tracking-number-lock.ts --bundle --platform=node --format=esm --target=node22 --outfile=scripts/dist/tracking-number-lock.mjs \
  && npm prune --omit=dev --ignore-scripts

FROM node:22-bookworm-slim
WORKDIR /app
ARG APP_VERSION=""
ENV NODE_ENV=production PORT=3000 NEXT_TELEMETRY_DISABLED=1 APP_VERSION=$APP_VERSION
# curl: Coolify's health check calls the app with it
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates curl && rm -rf /var/lib/apt/lists/*
COPY --from=build /app /app
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads
# A page still open from the build before asks for its CSS and JS after the
# switch-over, and the new container never had them: it came up unstyled.
# Every build's /_next/static is served from one folder on the shared volume
# that keeps the files of the builds before it (scripts/docker-start.sh).
# (While both containers serve, the proxy keeps each browser on one of them
# with a cookie — Coolify's labels, DEPLOY.md.)
RUN mv .next/static .next/static-build && ln -s /app/uploads/_next-static .next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 CMD curl -fsS -o /dev/null "http://127.0.0.1:${PORT:-3000}/login" || exit 1
CMD ["sh", "scripts/docker-start.sh"]
