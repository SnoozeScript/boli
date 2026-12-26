import { campaignClient } from "./campaigns";
import { database, migrate } from "./db";
import { dispatchConfig } from "./dispatch";
import { expireDispatch, runDispatch } from "./dispatch-worker";
import { cleanup, reconcile } from "./reconcile";
import { sarvam } from "./sarvam";
import { syncState } from "./schema";

const env = process.env;
const config = dispatchConfig(env);
const dial = sarvam(env);
const client = campaignClient(env);
const db = database();
await migrate(db);
let stopping = false;
process.once("SIGTERM", () => {
  stopping = true;
});
process.once("SIGINT", () => {
  stopping = true;
});

async function heartbeat() {
  const cursor = new Date();
  await db
    .insert(syncState)
    .values({ scope: "worker", cursor })
    .onConflictDoUpdate({ target: syncState.scope, set: { cursor, lastError: null } });
  await Bun.write("/tmp/boli-worker", cursor.toISOString());
}

async function loop(name: string, task: () => Promise<unknown>, ms: number) {
  while (!stopping) {
    try {
      await task();
    } catch {
      console.warn("Worker task failed", name);
    }
    const until = Date.now() + ms;
    while (!stopping && Date.now() < until)
      await Bun.sleep(Math.min(1000, Math.max(1, until - Date.now())));
  }
}

await heartbeat();
await Promise.all([
  loop(
    "outbound",
    async () => {
      if (config && dial && client) await runDispatch(db, config, dial, client);
    },
    1000,
  ),
  loop("heartbeat", heartbeat, 15000),
  loop("dnd", () => reconcile(db, env, "dnd", config), 15000),
  loop("analytics", () => reconcile(db, env, "analytics", config), 30000),
  loop("expiry", () => expireDispatch(db), 30000),
  loop("retention", () => cleanup(db), 60 * 60000),
]);
await db.$client.close();
