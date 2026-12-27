# Boli is a platform for creating and running multilingual phone surveys.
# Copyright (C) 2026 SnoozeScript
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published
# by the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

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
COPY deploy/revision.ts deploy/notices.ts ./deploy/
RUN bun deploy/revision.ts > REVISION
RUN bun --bun run build

FROM oven/bun:1.5.0-slim
WORKDIR /app
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/REVISION ./REVISION
COPY LICENSE ./LICENSE
COPY src/server ./src/server
COPY src/*.ts ./src/
COPY db ./db
USER bun
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=5 CMD ["bun","-e","process.exit((await fetch('http://127.0.0.1:3000/api/health')).ok ? 0 : 1)"]
CMD ["bun","src/server/index.ts"]
