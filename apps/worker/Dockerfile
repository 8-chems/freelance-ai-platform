FROM node:20-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS builder
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
COPY apps/worker/package.json apps/worker/
COPY packages/ai/package.json packages/ai/
COPY packages/config/package.json packages/config/
COPY packages/db/package.json packages/db/
COPY packages/documents/package.json packages/documents/
COPY packages/estimation/package.json packages/estimation/
COPY packages/graph-engine/package.json packages/graph-engine/
COPY packages/mcp-server/package.json packages/mcp-server/
COPY packages/ontology/package.json packages/ontology/
COPY packages/services/package.json packages/services/

RUN pnpm install --frozen-lockfile

COPY apps/worker apps/worker
COPY packages packages

RUN pnpm --filter @freelance/worker build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 worker

COPY --from=builder --chown=worker:nodejs /app/package.json /app/pnpm-workspace.yaml /app/pnpm-lock.yaml ./
COPY --from=builder --chown=worker:nodejs /app/apps/worker/package.json apps/worker/
COPY --from=builder --chown=worker:nodejs /app/apps/worker/dist apps/worker/dist
COPY --from=builder --chown=worker:nodejs /app/packages packages
COPY --from=builder --chown=worker:nodejs /app/node_modules node_modules
COPY --from=builder --chown=worker:nodejs /app/apps/worker/node_modules apps/worker/node_modules

USER worker

CMD ["node", "apps/worker/dist/index.js"]
