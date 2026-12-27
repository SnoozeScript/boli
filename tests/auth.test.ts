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

import { expect, test } from "bun:test";
import { createApp } from "../src/server/app";
import { authentication } from "../src/server/auth";
import { database, migrate } from "../src/server/db";
import { surveys } from "../src/server/surveys";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "Better Auth validates profile changes and revokes other sessions on password change",
  async () => {
    const db = database(process.env.TEST_DATABASE_URL);
    try {
      await migrate(db);
      const origin = "http://localhost:5173";
      const auth = authentication(db, origin, crypto.randomUUID());
      const app = createApp(db).route("/api", surveys(db, auth, origin));
      const request = (path: string, cookie = "", body?: object) =>
        app.request(`${origin}/api/${path}`, {
          method: body ? "POST" : "GET",
          headers: {
            "CF-Connecting-IP": "192.0.2.21",
            "Content-Type": "application/json",
            Origin: origin,
            Cookie: cookie,
          },
          body: body ? JSON.stringify(body) : undefined,
        });
      function session(response: Response) {
        expect(response.status).toBe(200);
        const token = response.headers
          .getSetCookie()
          .find((s) => s.startsWith("boli.session_token="));
        expect(token).toBeDefined();
        return token?.split(";")[0] ?? "";
      }
      const email = `${crypto.randomUUID()}@example.com`;
      const password = crypto.randomUUID();
      const signup = (name: string, value: string = password) =>
        request("auth/sign-up/email", "", { name, email, password: value });
      const login = (value: string) =>
        request("auth/sign-in/email", "", { email, password: value });
      const workspace = (cookie: string) => request("workspace/data", cookie);
      expect((await signup("Tester", "short")).status).toBe(400);
      expect((await signup("  ")).status).toBe(400);
      const first = session(await signup("Tester"));
      const second = session(await login(password));
      expect((await workspace(second)).status).toBe(200);
      const update = (name: string) => request("auth/update-user", first, { name });
      expect((await update(" ".repeat(5))).status).toBe(400);
      expect((await update("A".repeat(81))).status).toBe(400);
      expect((await update("  New name  ")).status).toBe(200);
      expect(await (await request("auth/get-session", second)).json()).toMatchObject({
        user: { name: "New name", email },
      });
      const newPassword = crypto.randomUUID();
      const change = (currentPassword: string) =>
        request("auth/change-password", first, {
          currentPassword,
          newPassword,
          revokeOtherSessions: true,
        });
      expect((await change("invalid")).ok).toBe(false);
      expect((await workspace(second)).status).toBe(200);
      const current = session(await change(password));
      expect((await workspace(second)).status).toBe(401);
      expect((await workspace(current)).status).toBe(200);
      expect((await request("auth/sign-out", current, {})).ok).toBe(true);
      expect((await workspace(current)).status).toBe(401);
      expect((await login(password)).status).toBe(401);
      expect((await login(newPassword)).status).toBe(200);
    } finally {
      await db.$client.close();
    }
  },
);
