FROM oven/bun:1.5.0 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM deps AS build
RUN bun install --frozen-lockfile
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
RUN bun --bun run build

FROM oven/bun:1.5.0-slim
WORKDIR /app
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY src/server ./src/server
COPY db ./db
USER bun
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=5 CMD ["bun","-e","process.exit((await fetch('http://127.0.0.1:3000/api/health')).ok ? 0 : 1)"]
CMD ["bun","src/server/index.ts"]
