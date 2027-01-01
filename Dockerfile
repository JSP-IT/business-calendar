# syntax=docker/dockerfile:1

# One Node process serves the web client and, in server mode, the API. Without configuration the image runs in local
# mode: it only serves the site, and every user's plan stays in their own browser. With OIDC_ISSUER and the other
# settings (see the README) it runs in server mode and stores the shared plan in SQLite under /data.
#
# The build stages run on the build machine: the client bundle, the compiled server and the server's runtime
# dependencies are plain JavaScript (no native modules; SQLite is built into Node), so multi-arch images need no
# emulation.

# 1. Build the web client and the server.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
RUN npm ci --no-audit --no-fund
COPY vite.config.js index.html ./
COPY public ./public
COPY src ./src
COPY scripts ./scripts
COPY server ./server
RUN npm run build && npm run build:server

# 2. Runtime dependencies of the server only (the client is bundled into dist).
FROM --platform=$BUILDPLATFORM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
RUN npm ci --omit=dev --workspace=server --no-audit --no-fund \
 && mkdir -p /out/data

# 3. Runtime image. It has no RUN steps, so it builds for any platform without emulation.
FROM node:24-alpine
# Address lookups use these threads. With Node's own four, a few apps that are missing would keep the lookups of the others
# waiting, so that they seem to be missing as well. SUITE_AGENDA_URLS takes 20 apps at most.
ENV NODE_ENV=production \
    UV_THREADPOOL_SIZE=24 \
    HOST=0.0.0.0 \
    PORT=8080 \
    DATABASE_PATH=/data/business-calendar.db \
    CLIENT_DIR=/app/dist
WORKDIR /app/server
COPY --from=deps /app/package.json /app/
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=build /app/server/package.json ./
COPY --from=build /app/server/dist ./dist
COPY --from=build /app/dist /app/dist
COPY --from=deps --chown=node:node /out/data /data
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "dist/server/src/index.js"]
