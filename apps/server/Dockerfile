FROM node:22-alpine AS install
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/engine/package.json packages/engine/package.json
COPY packages/schema/package.json packages/schema/package.json
RUN pnpm install --frozen-lockfile

FROM node:22-alpine AS runtime
RUN corepack enable
ENV NODE_ENV=production
WORKDIR /app
COPY --from=install --chown=node:node /app/node_modules ./node_modules
COPY --from=install --chown=node:node /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=install --chown=node:node /app/packages/engine/node_modules ./packages/engine/node_modules
COPY --from=install --chown=node:node /app/packages/schema/node_modules ./packages/schema/node_modules
COPY --chown=node:node package.json pnpm-workspace.yaml ./
COPY --chown=node:node apps/server ./apps/server
COPY --chown=node:node packages/engine ./packages/engine
COPY --chown=node:node packages/schema ./packages/schema
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "apps/server/src/main.ts"]
