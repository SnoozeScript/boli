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

import { Hono } from "hono";
import { isAppPath } from "../routes";
import type { Database } from "./db";
import { githubStars } from "./github-stars";
import { surveysTable } from "./schema";

const revision = (
  await Bun.file("REVISION")
    .text()
    .catch(() => "local")
).trim();

export function demoMedia(request: Request, media: Blob, type: "video/mp4" | "audio/mpeg") {
  const size = media.size;
  const headers = new Headers({
    "Content-Type": type,
    "Content-Disposition": "inline",
    "Accept-Ranges": "bytes",
    "Content-Length": String(size),
  });
  if (request.method === "HEAD") return new Response(null, { headers });

  // Browsers probe the first few bytes and then seek with single ranges.
  const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get("Range") ?? "");
  if (!range || (!range[1] && !range[2]) || request.headers.has("If-Range")) {
    return new Response(media, { headers });
  }
  const start = range[1] ? Number(range[1]) : Math.max(size - Number(range[2]), 0);
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end) {
    headers.set("Content-Range", `bytes */${size}`);
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(media.slice(start, end + 1), { status: 206, headers });
}

export function createApp(db: Database) {
  const app = new Hono();
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    if (c.req.path.startsWith("/api/")) c.header("Cache-Control", "no-store");
  });
  app.onError((err, c) => {
    console.error("Request failed", err.name);
    return c.json({ error: "Request failed" }, 500);
  });
  app.get("/docs/stars.json", async (c) => {
    const stars = await githubStars();
    c.header("Cache-Control", stars === null ? "no-store" : "public, max-age=60");
    return c.json({ stars });
  });
  app.get("/api/health", async (c) => {
    try {
      await db.select({ id: surveysTable.id }).from(surveysTable).limit(1);
      return c.json({ status: "ready", revision });
    } catch {
      return c.json({ status: "unavailable" }, 503);
    }
  });
  app.get("*", (c, next) => {
    if (isAppPath(c.req.path)) return new Response(Bun.file("dist/index.html"));
    if (/^\/docs\/[\w-]+$/.test(c.req.path)) return new Response(Bun.file("dist/docs/index.html"));
    return next();
  });
  app.get(
    "/THIRD_PARTY_NOTICES.md",
    () =>
      new Response(Bun.file("dist/THIRD_PARTY_NOTICES.md"), {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      }),
  );
  for (const page of ["demo", "checkpoint2", "checkpoint3", "docs"]) {
    app.get(`/${page}`, (c) => c.redirect(`/${page}/`, 308));
    app.get(`/${page}/`, () => new Response(Bun.file(`dist/${page}/index.html`)));
  }
  for (const file of [
    "demo/boli-demo.mp4",
    "demo/feedback.mp4",
    "checkpoint2/boli.mp4",
    "checkpoint2/voice-test.mp4",
    "checkpoint2/walkthrough.mp4",
    "checkpoint3/boli.mp4",
  ]) {
    app.get(`/${file}`, async (c) => {
      const video = Bun.file(`dist/${file}`);
      if (!(await video.exists())) return c.notFound();
      return demoMedia(c.req.raw, video, "video/mp4");
    });
  }
  for (const file of [
    "favicon.ico",
    "favicon.svg",
    "apple-touch-icon.png",
    "demo/index.html",
    "demo/en.vtt",
    "demo/hi.vtt",
    "demo/feedback.vtt",
    "demo/feedback-hi.vtt",
    "demo/feedback.webp",
    "use-cases/feedback.webp",
    "use-cases/skills.webp",
    "use-cases/ngo.webp",
    "demo/player.css",
    "demo/poster.webp",
    "checkpoint2/index.html",
    "checkpoint2/player.css",
    "checkpoint2/player.js",
    "checkpoint2/poster.webp",
    "checkpoint2/draft.webp",
    "checkpoint2/edit.webp",
    "checkpoint2/save.webp",
    "checkpoint2/interview.webp",
    "checkpoint2/answers.webp",
    "checkpoint2/boli.vtt",
    "checkpoint2/hand-pump.vtt",
    "docs/footer.css",
    "docs/guide.css",
    "docs/guide.js",
    "checkpoint2/voice-test.vtt",
    "checkpoint2/walkthrough.vtt",
    "checkpoint3/index.html",
    "checkpoint3/player.css",
    "checkpoint3/poster.webp",
    "checkpoint3/boli.vtt",
  ]) {
    app.get(`/${file}`, () => new Response(Bun.file(`dist/${file}`)));
  }
  app.get("/assets/:name", async (c) => {
    const name = c.req.param("name");
    if (!/^[\w.-]+\.(css|js|woff2|svg|webp|mp3)$/.test(name)) return c.notFound();
    const file = Bun.file(`dist/assets/${name}`);
    if (!(await file.exists())) return c.notFound();
    return name.endsWith(".mp3") ? demoMedia(c.req.raw, file, "audio/mpeg") : new Response(file);
  });
  return app;
}
