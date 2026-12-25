import { createApp } from "./app";
import { assistant } from "./assistant";
import { authentication } from "./auth";
import { campaignClient } from "./campaigns";
import { database, migrate } from "./db";
import { sarvam } from "./sarvam";
import { surveys } from "./surveys";

const db = database();
await migrate(db);
const app = createApp(db);
const origin = process.env.PUBLIC_URL || "http://localhost:5173";
const auth = authentication(db, origin, process.env.BETTER_AUTH_SECRET ?? "");
app.route(
  "/api",
  surveys(
    db,
    auth,
    origin,
    sarvam(process.env),
    process.env.BOLI_OPERATOR_ID,
    assistant(process.env),
    campaignClient(process.env),
  ),
);
const server = Bun.serve({
  hostname: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT || 3309),
  idleTimeout: 120,
  maxRequestBodySize: 1024 * 1024,
  fetch: app.fetch,
});
console.info(`Boli listening on ${server.url}`);
process.once("SIGTERM", async () => {
  await server.stop();
  await db.$client.close();
});
