// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { legacyPath } from "../src/routes";
import { createApp } from "../src/server/app";
import type { Database } from "../src/server/db";

test("old bookmarks resolve to clean routes served on refresh", async () => {
  const app = createApp({} as Database);
  const id = "12345678-1234-1234-1234-123456789abc";
  expect(legacyPath("#home")).toBe("/");
  for (const path of [
    "/signin",
    "/signup",
    "/dashboard",
    "/account",
    "/models",
    "/voice",
    "/surveys",
    "/trash",
    "/studio",
    `/studio/${id}`,
    "/calls",
    "/calls/limits",
    `/calls/${id}`,
    "/responses",
    "/responses/tests",
    `/responses/tests/${id}`,
    `/responses/call/${id}`,
    `/responses/campaign/${id}`,
  ]) {
    expect(legacyPath(`#${path.slice(1)}`)).toBe(path);
    expect(legacyPath(`#${path}`)).toBe(path);
    expect((await app.request(path)).status).toBe(200);
  }
  expect((await app.request("/docs/voice")).status).toBe(200);
  for (const path of ["/api/unknown", "/assets/missing.js", "/docs/missing.css", "/unknown"]) {
    expect(legacyPath(`#${path}`)).toBeUndefined();
    expect((await app.request(path)).status).toBe(404);
  }
});
