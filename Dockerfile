# Deux images : `api` (le service, sans outil de build) et `migrate` (prépare la base, puis s'arrête).
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY apps/api apps/api
COPY apps/web apps/web
RUN npm run build

FROM build AS migrate
USER node
WORKDIR /app/apps/api
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/cli/seed.js"]

FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# La ligne de commande de Prisma vient avec son client : 300 Mo inutiles ici, l’image « migrate » s’en charge.
RUN npm ci --omit=dev -w api --no-audit --no-fund \
  && cd node_modules && rm -rf prisma effect mysql2 typescript elkjs react react-dom @electric-sql \
    @prisma/studio-core @prisma/engines @prisma/fetch-engine @prisma/dev @prisma/config @prisma/query-plan-executor \
  && mkdir -p ../apps/api/node_modules

FROM node:24-slim AS api
ENV NODE_ENV=production API_HOST=0.0.0.0 LOG_JSON=true DD_TRACE_ENABLED=false DD_INSTRUMENTATION_TELEMETRY_ENABLED=false
# L'enquêteur envoie des extraits de session au modèle : ils ne doivent pas finir dans les traces.
ENV DD_TRACE_DISABLED_INSTRUMENTATIONS=anthropic,@anthropic-ai/sdk
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/apps/api/node_modules apps/api/node_modules
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/web/dist apps/web/dist
USER node
EXPOSE 4100
# Datadog se branche avant l'application pour suivre HTTP, PostgreSQL et Kafka. Sans DD_TRACE_ENABLED, il ne fait rien.
CMD ["node", "--import", "dd-trace/initialize.mjs", "apps/api/dist/main.js"]
