# syntax=docker/dockerfile:1
# Multi-stage build for the Next.js app (standalone output). Built by GitHub Actions (.github/workflows/deploy.yml)
# and pulled by the server, which never builds.
FROM node:22.24.0-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci

FROM node:22.24.0-alpine AS build
WORKDIR /app
# Build-time settings for error tracking and analytics (from GitHub repository secrets). The DSN and PostHog key are
# public by design and end up in the browser code. The Sentry auth token (to upload source maps) is a build secret: it
# is never stored in an image layer or in the build cache.
ARG SENTRY_DSN="" SENTRY_ORG="" SENTRY_PROJECT="" POSTHOG_KEY="" POSTHOG_HOST=""
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NODE_OPTIONS=--max-old-space-size=2560
RUN --mount=type=secret,id=sentry_auth_token \
    SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)" npm run build
# The background worker (scripts/worker.ts) and the database setup (scripts/migrate.ts), each bundled into one file.
RUN npm run build:worker && npm run build:migrate

FROM node:22.24.0-alpine AS run
# Links the image on GitHub Container Registry to this repository.
LABEL org.opencontainers.image.source="https://github.com/Prem790/schemata"
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/dist/worker.js ./worker.js
COPY --from=build /app/dist/migrate.js ./migrate.js
# Runs as the image's normal user, not root. The code stays owned by root, so a break-in can't change it; only the
# folder where Next.js keeps its temporary copies is writable.
RUN mkdir -p .next/cache && chown node:node .next/cache
USER node
EXPOSE 3000
CMD ["node", "server.js"]
