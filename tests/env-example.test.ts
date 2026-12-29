// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { parseEnv } from "node:util";
import { assistant } from "../src/server/assistant";
import { dispatchConfig } from "../src/server/dispatch";
import { policy } from "../src/server/dispatch-policy";

const example = await Bun.file(new URL("../.env.example", import.meta.url)).text();
const defaults = parseEnv(example);

test("local defaults work without provider credentials or live calls", () => {
  const url = new URL(defaults.DATABASE_URL ?? "");
  expect(url.hostname).toBe("127.0.0.1");
  expect(defaults.POSTGRES_PASSWORD).toBe(url.password);
  expect(defaults.BETTER_AUTH_SECRET?.length ?? 0).toBeGreaterThanOrEqual(32);
  expect(defaults.PUBLIC_URL).toBe("");
  expect(defaults.LIVE_CALLS).toBe("false");
  expect(defaults.TEST_DATABASE_URL).toBeUndefined();
  expect(assistant(defaults)).toBeUndefined();
  expect(dispatchConfig(defaults)).toBeUndefined();
  expect(policy(defaults)).toEqual(policy({}));
  for (const [name, value] of Object.entries(defaults)) {
    if (name.endsWith("_KEY") || (name.startsWith("SARVAM_") && name.endsWith("_SECRET")))
      expect(value).toBe("");
  }
});

test("the template documents Compose inputs and keeps optional overrides inactive", async () => {
  const documented = new Set([...example.matchAll(/^(?:# )?([A-Z0-9_]+)=/gm)].map((m) => m[1]));
  for (const file of ["compose.yml", "compose.local.yml"]) {
    const compose = await Bun.file(new URL(`../${file}`, import.meta.url)).text();
    for (const [, name] of compose.matchAll(/\$\{([A-Z0-9_]+)/g))
      expect(documented.has(name), name).toBe(true);
  }
  for (const name of ["HOST", "PORT", "NODE_ENV", "DB_PORT", "WEB_PORT", "TEST_DATABASE_URL"]) {
    expect(documented.has(name), name).toBe(true);
    expect(defaults[name]).toBeUndefined();
  }
});
