import { createApp } from "./app";
import { database, migrate } from "./db";

const db = database();
await migrate(db);
const app = createApp(db);
const server = Bun.serve({
  hostname: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT || 3000),
  maxRequestBodySize: 1024 * 1024,
  fetch: app.fetch,
});
console.info(`Boli listening on ${server.url}`);
process.once("SIGTERM", async () => {
  await server.stop();
  await db.close();
});
