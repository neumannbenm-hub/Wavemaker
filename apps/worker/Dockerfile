# Always-on worker image for Railway (built from the repo root:
#   docker build -f apps/worker/Dockerfile .)
# Phase 2 switches the base to the Playwright image for browser-login agents.
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/worker ./apps/worker
RUN pnpm install --frozen-lockfile --prod --filter @bg/worker... --ignore-scripts
USER node
EXPOSE 8080
WORKDIR /app/apps/worker
CMD ["node_modules/.bin/tsx", "src/index.ts"]
