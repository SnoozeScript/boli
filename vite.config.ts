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

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";
import { noticePlugins } from "./deploy/notices";
import { githubStars } from "./src/server/github-stars";
import { renderGuide } from "./src/web/guide";

const notices = noticePlugins();

export default defineConfig({
  build: { rollupOptions: { input: { main: "index.html", recording: "src/web/recording.ts" } } },
  publicDir: "src/web/public",
  worker: { plugins: notices.workers },
  plugins: [
    notices.client,
    {
      name: "public-players",
      writeBundle({ dir }, bundle) {
        // Vite copies publicDir verbatim. Give each player asset a stable cache
        // key so a new page cannot load the previous release's script or styles.
        if (!dir) return;
        const entry = Object.values(bundle).find(
          (file) => file.type === "chunk" && file.isEntry && file.name === "recording",
        );
        if (!entry) throw new Error("Missing recording page entry");
        const fonts = Object.keys(bundle).find(
          (file) => file.startsWith("assets/fonts-") && file.endsWith(".css"),
        );
        for (const folder of ["demo", "checkpoint2", "checkpoint3"]) {
          const player = join(dir, folder, "index.html");
          const source = readFileSync(player, "utf8").replace(
            "/src/web/recording.ts",
            `/${entry.fileName}`,
          );
          writeFileSync(
            player,
            fonts
              ? source.replace("</head>", `<link rel="stylesheet" href="/${fonts}">\n  </head>`)
              : source,
          );
        }
        for (const folder of ["demo", "checkpoint2", "checkpoint3", "docs"]) {
          const page = join(dir, folder, "index.html");
          // The CDN also caches MP4s. Keep the walkthrough, its poster and
          // its caption track together when replacing a clip at the same URL.
          const html = readFileSync(page, "utf8").replace(
            /\/(?:demo|checkpoint2|checkpoint3|docs)\/[\w-]+\.(?:css|js|webp)(?=")|\/(?:demo|checkpoint3)\/[\w-]+\.(?:mp4|vtt)(?=")/g,
            (url) => {
              if (!url.startsWith(`/${folder}/`)) return url;
              const hash = createHash("sha256")
                .update(readFileSync(join(dir, url)))
                .digest("hex");
              return `${url}?v=${hash.slice(0, 12)}`;
            },
          );
          writeFileSync(page, folder === "docs" ? renderGuide(html) : html);
        }
      },
      configureServer(server) {
        server.middlewares.use("/docs/stars.json", async (_req, res) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ stars: await githubStars() }));
        });
        // Match the public player route before Vite falls back to the main app.
        server.middlewares.use((req, res, next) => {
          if (/^\/docs(?:\/(?:index\.html|[\w-]+)?)?(?:\?|$)/.test(req.url ?? "")) {
            const page = join(server.config.publicDir, "docs/index.html");
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.setHeader("Cache-Control", "no-cache");
            res.end(renderGuide(readFileSync(page, "utf8")));
            return;
          }
          req.url = req.url?.replace(
            /^\/(demo|checkpoint2|checkpoint3)\/?(?=\?|$)/,
            "/$1/index.html",
          );
          next();
        });
      },
    },
  ],
  server: { proxy: { "/api": { target: "http://127.0.0.1:3309", ws: true } } },
});
