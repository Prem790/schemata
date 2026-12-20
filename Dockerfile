# Multi-stage build for the Next.js app (standalone output).
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
# Build-time settings for error tracking and analytics (passed by docker-compose.prod.yml from .env.production).
# They exist only in this build stage: the final image below doesn't contain them.
ARG SENTRY_DSN="" SENTRY_ORG="" SENTRY_PROJECT="" SENTRY_AUTH_TOKEN="" POSTHOG_KEY="" POSTHOG_HOST=""
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NODE_OPTIONS=--max-old-space-size=2560
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
EXPOSE 3000
CMD ["node", "server.js"]
