import { Hono } from "hono";
import type { Database } from "./db";
import { surveysTable } from "./schema";

const revision = (
  await Bun.file("REVISION")
    .text()
    .catch(() => "local")
).trim();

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
  app.get("/api/health", async (c) => {
    try {
      await db.select({ id: surveysTable.id }).from(surveysTable).limit(1);
      return c.json({ status: "ready", revision });
    } catch {
      return c.json({ status: "unavailable" }, 503);
    }
  });
  app.get("/", () => new Response(Bun.file("dist/index.html")));
  for (const file of ["favicon.ico", "favicon.svg", "apple-touch-icon.png"]) {
    app.get(`/${file}`, () => new Response(Bun.file(`dist/${file}`)));
  }
  app.get("/assets/:name", (c) => {
    const name = c.req.param("name");
    if (!/^[\w.-]+\.(css|js|woff2|svg|webp)$/.test(name)) return c.notFound();
    return new Response(Bun.file(`dist/assets/${name}`));
  });
  return app;
}
