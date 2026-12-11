# syntax=docker/dockerfile:1.7
# =============================================================================
# Jirevale — Frontend (Next.js App Router, saída standalone)
#
# NEXT_PUBLIC_API_URL é embutida no bundle durante o build (variável pública do Next):
#   docker build -t jirevale-frontend \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.seudominio.com ./frontend
# =============================================================================

ARG NODE_IMAGE=node:22-alpine

# -----------------------------------------------------------------------------
# base
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false

# -----------------------------------------------------------------------------
# deps: dependências exatas do lockfile
# -----------------------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# -----------------------------------------------------------------------------
# build: lint + build limpo do Next.js (o `next build` gera os tipos das rotas e faz o typecheck)
# -----------------------------------------------------------------------------
FROM base AS build
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_OUTPUT_STANDALONE=true
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN test -n "$NEXT_PUBLIC_API_URL" \
    || (echo "Erro: informe --build-arg NEXT_PUBLIC_API_URL=<URL pública da API>" >&2 && exit 1)
RUN rm -rf .next \
 && npm run lint \
 && npm run build

# -----------------------------------------------------------------------------
# runtime: somente o servidor standalone + assets estáticos
# -----------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/login').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

STOPSIGNAL SIGTERM
CMD ["node", "server.js"]
