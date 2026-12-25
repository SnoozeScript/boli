import type { SQL } from "bun";
import { Hono } from "hono";

export function createApp(db: SQL) {
  const app = new Hono();
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    if (c.req.path.startsWith("/api/")) c.header("Cache-Control", "no-store");
  });
  app.onError((err, c) => {
    console.error("Request failed", err.name);
    return c.json({ error: "Request failed" }, 500);
  });
  app.get("/api/health", async (c) => {
    try {
      await db`SELECT 1 FROM migrations LIMIT 1`;
      return c.json({ status: "ready" });
    } catch {
      return c.json({ status: "unavailable" }, 503);
    }
  });
  app.get("/", () => new Response(Bun.file("dist/index.html")));
  app.get("/assets/:name", (c) => {
    const name = c.req.param("name");
    if (!/^[\w.-]+\.(css|js|woff2|svg)$/.test(name)) return c.notFound();
    return new Response(Bun.file(`dist/assets/${name}`));
  });
  return app;
}
