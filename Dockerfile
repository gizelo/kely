FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.19.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY next.config.ts next-env.d.ts tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY public ./public
COPY migrations ./migrations
RUN pnpm exec next build --webpack && rm -rf .next/cache

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN apt-get update \
  && apt-get install -y --no-install-recommends fontconfig tini \
  && rm -rf /var/lib/apt/lists/*
# node_modules first, so the browser layer below stays cached until the lockfile changes.
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
# The headless shell at the version the lockfile pins, plus its system libraries; installed as root, run as node.
RUN ./node_modules/.bin/playwright install --with-deps --only-shell chromium \
  && rm -rf /var/lib/apt/lists/* /root/.cache
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/next.config.ts /app/next-env.d.ts /app/tsconfig.json ./
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/migrations ./migrations
USER node
EXPOSE 10000
# tini reaps the Chromium helpers that get reparented to PID 1; Render offers no `docker run --init`.
ENTRYPOINT ["/usr/bin/tini", "--"]
# The checks run and exit before Next.js replaces the shell, so no launcher process stays in memory beside it.
CMD ["sh", "-c", "node --import tsx scripts/cloud-start.ts && exec node node_modules/next/dist/bin/next start --hostname 0.0.0.0 --port \"${PORT:-10000}\""]
