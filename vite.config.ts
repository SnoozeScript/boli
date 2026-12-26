import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: "src/web/public",
  plugins: [
    {
      name: "public-players",
      writeBundle({ dir }) {
        // Vite copies publicDir verbatim. Give each player asset a stable cache
        // key so a new page cannot load the previous release's script or styles.
        if (!dir) return;
        const root = join(dir, "checkpoint2");
        const page = join(root, "index.html");
        const html = readFileSync(page, "utf8").replace(
          /\/checkpoint2\/([\w-]+\.(?:css|js|webp))(?=")/g,
          (url, file) => {
            const hash = createHash("sha256")
              .update(readFileSync(join(root, file)))
              .digest("hex");
            return `${url}?v=${hash.slice(0, 12)}`;
          },
        );
        writeFileSync(page, html);
      },
      configureServer(server) {
        // Match the public player route before Vite falls back to the main app.
        server.middlewares.use((req, _res, next) => {
          req.url = req.url?.replace(/^\/(demo|checkpoint2)\/?(?=\?|$)/, "/$1/index.html");
          next();
        });
      },
    },
  ],
  server: { proxy: { "/api": { target: "http://127.0.0.1:3309", ws: true } } },
});
