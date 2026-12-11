# syntax=docker/dockerfile:1.7
# =============================================================================
# Jirevale — Backend (Fastify + Prisma 7 + BullMQ)
#
# Alvos:
#   runtime  (padrão)  API em produção: `node dist/server.js`, usuário não-root, só dependências de produção
#   migrator           Prisma CLI + tsx: `prisma migrate deploy` (padrão) e `npm run seed`
#
#   docker build -t jirevale-backend ./backend
#   docker build -t jirevale-backend-migrator --target migrator ./backend
# =============================================================================

ARG NODE_IMAGE=node:22-alpine

# -----------------------------------------------------------------------------
# base: imagem comum
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false

# -----------------------------------------------------------------------------
# deps: todas as dependências (inclui Prisma CLI, TypeScript e tsx)
# -----------------------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# O postinstall roda `prisma generate`; o prisma.config.ts exige DATABASE_URL, mas a
# geração não abre conexão — um valor fictício, só neste comando, é suficiente.
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" npm ci

# -----------------------------------------------------------------------------
# build: gera o Prisma Client e compila o TypeScript (build limpo)
# -----------------------------------------------------------------------------
FROM deps AS build
COPY tsconfig.json tsconfig.seed.json ./
COPY src ./src
RUN rm -rf dist src/generated \
 && DATABASE_URL="postgresql://build:build@localhost:5432/build" npx prisma generate \
 && npm run typecheck \
 && npm run build

# -----------------------------------------------------------------------------
# migrator: executa migrations (e, opcionalmente, o seed de demonstração)
#   docker run --rm -e DATABASE_URL=... jirevale-backend-migrator
#   docker run --rm -e DATABASE_URL=... jirevale-backend-migrator npm run seed
# -----------------------------------------------------------------------------
FROM build AS migrator
ENV NODE_ENV=production
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

# -----------------------------------------------------------------------------
# prod-deps: somente dependências de produção (sem scripts: o client já vem do build)
# -----------------------------------------------------------------------------
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts \
 && npm cache clean --force

# -----------------------------------------------------------------------------
# runtime: imagem final da API
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3333

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./

USER node
EXPOSE 3333

# Liveness: o processo responde (dependências são verificadas em GET /ready)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3333) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# SIGTERM dispara o encerramento gracioso (HTTP → workers/filas → Redis → Prisma)
STOPSIGNAL SIGTERM
CMD ["node", "dist/server.js"]
