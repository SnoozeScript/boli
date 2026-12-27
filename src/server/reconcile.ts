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

import { and, eq, lt, lte } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "./db";
import { addSuppression, type DispatchConfig, phoneHash, syncScope } from "./dispatch";
import { ingestResult } from "./results";
import { phone, settings } from "./sarvam";
import { dispatchSuppressions, resultsInbox, syncState, turnSessions } from "./schema";
import { callingLanguage } from "./turns-values";

const minute = 60000;
const day = 1440 * minute;
type Config = z.infer<typeof settings>;
type Read = (url: URL, options: RequestInit) => Promise<Response>;
class ProviderError extends Error {
  constructor(
    readonly status: number,
    readonly delay: number,
  ) {
    super("Read unavailable");
  }
}
async function read(config: Config, path: string, request: Read, query?: URLSearchParams) {
  const url = new URL(`https://apps.sarvam.ai/api/${path}`);
  if (query) url.search = query.toString();
  const result = await request(url, {
    method: "GET",
    headers: { "X-API-Key": config.SARVAM_API_KEY },
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (!result.ok) {
    const value = result.headers.get("Retry-After") ?? "";
    const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    throw new ProviderError(result.status, Number.isFinite(delay) ? Math.max(0, delay) : 0);
  }
  return result;
}
const item = z.object({
  channel_direction: z.string(),
  channel_type: z.string(),
  is_debug_call: z.union([z.boolean(), z.literal(0), z.literal(1)]),
  attempt_id: z.string().min(1),
  app_version: z.number().int().positive(),
  interaction_id: z.string().nullish(),
  campaign_id: z.string().nullish(),
  cohort_id: z.string().nullish(),
  user_identifier: z.string().nullish(),
  end_datetime: z.string().nullish(),
  attempted_at: z.string().nullish(),
  connectivity_status: z.enum(["connected", "busy", "no_answer", "failed"]).nullish(),
  duration_in_seconds: z.number().nullish(),
  language_name: z.string().nullish(),
  agent_variables: z.record(z.string(), z.unknown()).nullish(),
});
const page = z.object({
  items: z.array(item),
  offset: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
function instant(date: string) {
  const time = Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(date) ? date : `${date}Z`);
  if (!Number.isFinite(time)) throw new Error("Invalid attempt time");
  return new Date(time);
}
async function importAttempt(db: Database, app: string, p: z.infer<typeof item>, ownerId?: string) {
  if (
    p.channel_direction !== "outbound" ||
    p.channel_type !== "v2v" ||
    p.is_debug_call ||
    !p.connectivity_status
  )
    return;
  const date = p.end_datetime || (p.connectivity_status !== "connected" && p.attempted_at);
  if (!date) return;
  const common = {
    app,
    attempt: p.attempt_id,
    status: p.connectivity_status,
    at: instant(date),
    interaction: p.interaction_id || null,
    variables: p.agent_variables,
    version: p.app_version,
    duration: p.duration_in_seconds,
    language: callingLanguage(p.language_name ?? ""),
  };
  if (p.campaign_id && p.cohort_id) {
    const state = await ingestResult(
      db,
      { ...common, campaign: p.campaign_id, cohort: p.cohort_id, invitation: p.user_identifier },
      { kind: "analytics", ownerId },
    );
    if (state !== "unmatched") return;
  }
  // Instant calls can also have provider-internal campaign IDs. Match direct
  // records only by the exact returned attempt or the private invitation UUID.
  const run = z.uuid().safeParse(p.agent_variables?.boli_run_id).data;
  await ingestResult(db, { ...common, invitation: run }, { kind: "analytics", ownerId });
}

export async function readAttempts(
  db: Database,
  config: Config,
  start: Date,
  end: Date,
  request: Read = fetch,
  ownerId?: string,
) {
  const path =
    "analytics/v1/" +
    [config.SARVAM_ORG_ID, config.SARVAM_WORKSPACE_ID, config.SARVAM_APP_ID]
      .map(encodeURIComponent)
      .join("/") +
    "/attempts";
  const query = new URLSearchParams({
    start_datetime: start.toISOString().replace("Z", "+00:00"),
    end_datetime: end.toISOString().replace("Z", "+00:00"),
    limit: "250",
    filter_conditions: JSON.stringify([
      { field: "channel_direction", operator: "equals", value: "outbound" },
    ]),
  });
  let offset = 0;
  for (;;) {
    query.set("offset", String(offset));
    const response = await read(config, path, request, query);
    const data = page.parse(await response.json());
    if (data.offset !== offset || (!data.items.length && data.total > offset))
      throw new Error("Missing analytics page");
    for (const row of data.items) await importAttempt(db, config.SARVAM_APP_ID, row, ownerId);
    offset += data.items.length;
    if (offset >= data.total) return;
  }
}

// Parse just the first column of the workspace export, respecting escaped
// quotes and embedded newlines in the free-text reason. Ignore all other data.
export function dndNumbers(csv: string) {
  const numbers = new Set<string>();
  let quoted = false,
    first = true,
    cell = "",
    header = false;
  const data = `${csv.replace(/^\uFEFF/, "")}\n`;
  for (let i = 0; i < data.length; i++) {
    const ch = data[i];
    if (ch === '"') {
      if (quoted && data[i + 1] === '"') {
        if (first) cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && ch === ",") {
      first = false;
    } else if (!quoted && ch === "\n") {
      const name = cell.trim();
      if (!header) {
        if (name !== "phone_number") throw new Error("Unknown DND format");
        header = true;
      } else if (name || !first) numbers.add(phone.parse(name));
      cell = "";
      first = true;
    } else if (first) cell += ch;
  }
  if (quoted || !header) throw new Error("Invalid DND list");
  return numbers;
}
async function importDnd(db: Database, config: Config, dispatch: DispatchConfig, request: Read) {
  const path =
    "user-context/v1/orgs/" +
    encodeURIComponent(config.SARVAM_ORG_ID) +
    "/workspaces/" +
    encodeURIComponent(config.SARVAM_WORKSPACE_ID) +
    "/dnd/phone-numbers/export";
  const res = await read(config, path, request);
  const hashes = Array.from(dndNumbers(await res.text()), (p) => phoneHash(dispatch, p));
  const prior = await db
    .select({ hash: dispatchSuppressions.phoneHash })
    .from(dispatchSuppressions)
    .where(eq(dispatchSuppressions.ownerId, dispatch.ownerId));
  const existing = new Set(prior.map((p) => p.hash));
  // Additions only. Removing a provider block never erases a Boli opt-out.
  for (const hash of hashes)
    if (!existing.has(hash))
      await db.transaction((tx) => addSuppression(tx, dispatch.ownerId, hash));
}

type Scope = "analytics" | "dnd";
export async function reconcile(
  db: Database,
  env: NodeJS.ProcessEnv,
  scope: Scope,
  dispatch?: DispatchConfig,
  request: Read = fetch,
  now = new Date(),
) {
  const config = settings.safeParse(env).data;
  if (!config || (scope === "dnd" && !dispatch?.providerDnd)) return;
  const lease = crypto.randomUUID();
  const later = (ms: number) => new Date(now.getTime() + ms);
  const scopeId = syncScope(scope, dispatch);
  await db.insert(syncState).values({ scope: scopeId, nextAt: now }).onConflictDoNothing();
  const [claim] = await db
    .update(syncState)
    .set({ lease, nextAt: later(10 * minute) })
    .where(and(eq(syncState.scope, scopeId), lte(syncState.nextAt, now)))
    .returning();
  if (!claim) return;
  const owns = and(eq(syncState.scope, scopeId), eq(syncState.lease, lease));
  const deep = !claim.rescan || claim.rescan <= later(-day);
  try {
    let cursor = now;
    if (scope === "dnd" && dispatch) await importDnd(db, config, dispatch, request);
    if (scope === "analytics") {
      const start = new Date(
        Math.min(
          claim.cursor ? claim.cursor.getTime() - 15 * minute : Infinity,
          deep ? later(-2 * day).getTime() : now.getTime(),
        ),
      );
      cursor = new Date(Math.min(start.getTime() + 3 * day, now.getTime()));
      await readAttempts(db, config, start, cursor, request, env.BOLI_OPERATOR_ID);
    }
    await db
      .update(syncState)
      .set({
        cursor,
        rescan: deep && cursor >= now ? now : claim.rescan,
        lastError: null,
        nextAt: later(cursor < now ? 1000 : scope === "dnd" ? 3 * minute : 5 * minute),
        lease: null,
      })
      .where(owns);
    return true;
  } catch (e) {
    const error = e instanceof ProviderError ? `HTTP ${e.status}` : "Sync incomplete";
    const delay = Math.max(
      claim.lastError ? 5 * minute : minute,
      e instanceof ProviderError ? e.delay : 0,
    );
    await db
      .update(syncState)
      .set({ nextAt: later(delay + Math.random() * 10000), lease: null, lastError: error })
      .where(owns);
    console.warn("Provider read paused", scope, error);
    return false;
  }
}
export async function cleanup(db: Database) {
  const now = Date.now();
  await db
    .delete(turnSessions)
    .where(and(eq(turnSessions.mode, "practice"), lt(turnSessions.expiresAt, new Date(now))));
  await db.delete(turnSessions).where(lt(turnSessions.expiresAt, new Date(now - 7 * day)));
  await db.delete(resultsInbox).where(lt(resultsInbox.receivedAt, new Date(now - 30 * day)));
}
