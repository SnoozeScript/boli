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
import { createApp, demoMedia } from "../src/server/app";
import type { Database } from "../src/server/db";

const clip = new Blob(["0123456789"]);
function play(range?: string, method = "GET") {
  const headers = range ? { Range: range } : undefined;
  return demoMedia(
    new Request("https://example.org/demo/boli-demo.mp4", { method, headers }),
    clip,
    "video/mp4",
  );
}

test("the homepage voice sample supports inline audio and byte ranges", async () => {
  const request = new Request("https://example.org/assets/hand-pump-test.mp3", {
    headers: { Range: "bytes=0-1" },
  });
  const response = demoMedia(request, clip, "audio/mpeg");
  expect(response.status).toBe(206);
  expect(response.headers.get("Content-Type")).toBe("audio/mpeg");
  expect(await response.text()).toBe("01");
});

test("public recordings use directory URLs and only serve known assets", async () => {
  const app = createApp({} as Database);
  for (const page of ["demo", "checkpoint2", "checkpoint3"]) {
    const redirect = await app.request(`/${page}`);
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get("Location")).toBe(`/${page}/`);
    expect((await app.request(`/${page}/other.mp4`)).status).toBe(404);
  }
});

test("video plays inline and HEAD describes the full file", async () => {
  const full = play();
  expect(full.status).toBe(200);
  expect(full.headers.get("Content-Type")).toBe("video/mp4");
  expect(full.headers.get("Content-Disposition")).toBe("inline");
  expect(full.headers.get("Accept-Ranges")).toBe("bytes");
  expect(await full.text()).toBe("0123456789");
  const head = play("bytes=0-1", "HEAD");
  expect(head.status).toBe(200);
  expect(head.headers.get("Content-Length")).toBe("10");
  expect(head.body).toBeNull();
});

test("the player can probe and seek without downloading the whole file", async () => {
  for (const [range, contentRange, body] of [
    ["bytes=0-1", "bytes 0-1/10", "01"],
    ["bytes=3-5", "bytes 3-5/10", "345"],
    ["bytes=8-", "bytes 8-9/10", "89"],
    ["bytes=-3", "bytes 7-9/10", "789"],
    ["bytes=9-50", "bytes 9-9/10", "9"],
  ] as const) {
    const response = play(range);
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe(contentRange);
    expect(response.headers.get("Content-Length")).toBe(String(body.length));
    expect(await response.text()).toBe(body);
  }
  for (const range of ["bytes=10-", "bytes=9-2", "bytes=-0"]) {
    const response = play(range);
    expect(response.status).toBe(416);
    expect(response.headers.get("Content-Range")).toBe("bytes */10");
    expect(response.body).toBeNull();
  }
});
