# syntax=docker/dockerfile:1
# Provenance web image: the Next.js standalone server. Build from apps/web:
#   docker build -t provenance-web apps/web
# The /api rewrite target is fixed at build time (Next resolves rewrites during `next build`).

FROM node:26.12-alpine AS deps
WORKDIR /web
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

FROM node:26.12-alpine AS build
WORKDIR /web
ARG API_ORIGIN=http://api:8000
# NEXT_PUBLIC_* values are inlined into the browser bundle at build time; .env.development (where
# local dev sets it) is not read by a production build. true shows "Continue as demo user".
ARG NEXT_PUBLIC_DEMO_MODE=true
ENV API_ORIGIN=$API_ORIGIN NEXT_PUBLIC_DEMO_MODE=$NEXT_PUBLIC_DEMO_MODE NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /web/node_modules node_modules
COPY . .
# public/ holds no tracked files, so a fresh clone has none; the run stage copies it.
RUN mkdir -p public && npm run build

FROM node:26.12-alpine
LABEL org.opencontainers.image.source=https://github.com/iamathulm/provenance
WORKDIR /web
# The /api route handler reads API_ORIGIN when it runs, not only at build time.
ARG API_ORIGIN=http://api:8000
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 API_ORIGIN=$API_ORIGIN
COPY --from=build --chown=node:node /web/.next/standalone ./
COPY --from=build --chown=node:node /web/.next/static .next/static
COPY --from=build --chown=node:node /web/public public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
