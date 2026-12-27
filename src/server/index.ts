/*
 * Boli is a platform for creating and running multilingual phone surveys.
 * Copyright (C) 2026 SnoozeScript
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { createApp } from "./app";
import { assistant } from "./assistant";
import { authentication } from "./auth";
import { campaignClient } from "./campaigns";
import { database, migrate } from "./db";
import { dispatchConfig } from "./dispatch";
import { rehearsalWebsocket } from "./rehearsal";
import { sarvam } from "./sarvam";
import { surveys } from "./surveys";

const db = database();
await migrate(db);
const app = createApp(db);
const origin = process.env.PUBLIC_URL || "http://localhost:5173";
const managed = process.env.BOLI_OPERATOR_ID ? process.env : {};
const auth = authentication(db, origin, process.env.BETTER_AUTH_SECRET ?? "");
app.route(
  "/api",
  surveys(
    db,
    auth,
    origin,
    sarvam(managed),
    process.env.BOLI_OPERATOR_ID,
    assistant(process.env),
    campaignClient(managed),
    dispatchConfig(managed),
  ),
);
const server = Bun.serve({
  hostname: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT || 3309),
  idleTimeout: 120,
  maxRequestBodySize: 1024 * 1024,
  fetch: app.fetch,
  websocket: rehearsalWebsocket,
});
console.info(`Boli listening on ${server.url}`);
process.once("SIGTERM", async () => {
  await server.stop();
  await db.$client.close();
});
