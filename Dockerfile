FROM oven/bun:1.5.0 AS deps
WORKDIR /app
COPY package.json bun.lock ./
# The browser SDK pulls in the npm node package. Its installer requires npm,
# but neither the browser bundle nor the Bun server uses those native binaries.
RUN bun install --frozen-lockfile --ignore-scripts --production

FROM deps AS build
RUN bun install --frozen-lockfile --ignore-scripts
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY db ./db
COPY Dockerfile ./Dockerfile
COPY deploy/revision.ts ./deploy/revision.ts
RUN bun deploy/revision.ts > REVISION
RUN bun --bun run build

FROM oven/bun:1.5.0-slim
WORKDIR /app
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/REVISION ./REVISION
COPY src/server ./src/server
COPY src/*.ts ./src/
COPY db ./db
USER bun
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=5 CMD ["bun","-e","process.exit((await fetch('http://127.0.0.1:3000/api/health')).ok ? 0 : 1)"]
CMD ["bun","src/server/index.ts"]
