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

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import type { Database } from "./db";
import * as schema from "./schema";

function displayName(name: string) {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80)
    throw new APIError("BAD_REQUEST", { message: "Enter a name between 1 and 80 characters." });
  return trimmed;
}

export function authentication(db: Database, origin: string, secret: string) {
  if (secret.length < 32) throw new Error("Set BETTER_AUTH_SECRET to a random secret");
  return betterAuth({
    appName: "Boli",
    baseURL: origin,
    secret,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    databaseHooks: {
      user: {
        create: { before: async (user) => ({ data: { ...user, name: displayName(user.name) } }) },
        update: {
          before: async (user) => ({
            data: user.name === undefined ? user : { ...user, name: displayName(user.name) },
          }),
        },
      },
    },
    rateLimit: { enabled: true },
    advanced: { cookiePrefix: "boli", ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
  });
}
export type Auth = ReturnType<typeof authentication>;
