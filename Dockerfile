# syntax=docker/dockerfile:1

# ---- Workspace dependencies (shared by the Node services and the web build) ----
FROM node:22-bookworm-slim AS deps
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/agents/package.json packages/agents/
COPY packages/contracts/package.json packages/contracts/
COPY packages/database/package.json packages/database/
COPY packages/document-processing/package.json packages/document-processing/
# pnpm retries each download (pnpm-workspace.yaml); the whole install is retried twice more
# so a network drop on the jury's machine does not stop `docker compose up --build`.
RUN for attempt in 1 2 3; do \
      pnpm install --frozen-lockfile && exit 0; \
      echo "pnpm install failed (attempt $attempt), retrying in 10 s"; sleep 10; \
    done; exit 1
COPY . .

# ---- API, worker and one-shot setup ----
FROM deps AS app
ENV NODE_ENV=production
CMD ["node", "apps/api/src/index.js"]

# ---- Web interface: static build served by nginx ----
FROM deps AS web-build
RUN pnpm --filter @tenderpilot/web run build

FROM nginx:1.27-alpine AS web
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/apps/web/dist /usr/share/nginx/html
