# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Baked into the client bundle at build time (shows the one-click demo logins).
ARG NEXT_PUBLIC_DEMO_MODE=false
ENV NEXT_PUBLIC_DEMO_MODE=$NEXT_PUBLIC_DEMO_MODE NEXT_TELEMETRY_DISABLED=1
# Server-side calls and the /api rewrite go here; in production Caddy routes /api itself.
ARG API_INTERNAL_URL=http://solarplan-api:8880
ENV API_INTERNAL_URL=$API_INTERNAL_URL
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3880 HOSTNAME=0.0.0.0
# Idle connections stay open longer than Caddy keeps them (2 minutes). Otherwise one closes just as Caddy uses it, and the visitor gets a 502.
ENV KEEP_ALIVE_TIMEOUT=150000
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3880
CMD ["node", "server.js"]
