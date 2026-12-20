# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
RUN apk add --no-cache openssl
RUN corepack enable && corepack prepare pnpm@10.28.1 --activate

WORKDIR /app

# Copy workspace manifests for deterministic dependency resolution
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json

RUN pnpm install --frozen-lockfile --filter @dokandesk/shared... --filter @dokandesk/api...

# Copy source and build shared + api
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN pnpm --filter @dokandesk/shared build \
  && pnpm --filter @dokandesk/api exec prisma generate \
  && pnpm --filter @dokandesk/api build

FROM node:22-alpine AS runner
RUN apk add --no-cache openssl \
  && addgroup -g 1001 -S dokandesk \
  && adduser -S dokandesk -u 1001 -G dokandesk

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=builder --chown=dokandesk:dokandesk /app/package.json ./package.json
COPY --from=builder --chown=dokandesk:dokandesk /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=builder --chown=dokandesk:dokandesk /app/node_modules ./node_modules
COPY --from=builder --chown=dokandesk:dokandesk /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder --chown=dokandesk:dokandesk /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=builder --chown=dokandesk:dokandesk /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder --chown=dokandesk:dokandesk /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder --chown=dokandesk:dokandesk /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder --chown=dokandesk:dokandesk /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder --chown=dokandesk:dokandesk /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=dokandesk:dokandesk /app/apps/api/docker-entrypoint.sh ./apps/api/docker-entrypoint.sh

RUN mkdir -p /app/apps/api/uploads && chown -R dokandesk:dokandesk /app/apps/api/uploads \
  && chmod +x /app/apps/api/docker-entrypoint.sh

WORKDIR /app/apps/api
USER dokandesk

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/app/apps/api/docker-entrypoint.sh"]
