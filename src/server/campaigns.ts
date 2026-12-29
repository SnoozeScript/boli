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

import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { phoneCompatible } from "../builder";
import { callOverrides } from "../call-languages";
import { attemptsPerSecond, callingWindow, recipientLimit, windowError } from "../campaign-plan";
import { hasCalling, languages, type Survey, surveyVersion } from "../shared";
import { reportingCampaign } from "./attempt-history";
import type { Database } from "./db";
import { type DispatchConfig, queueCampaign, retryFields } from "./dispatch";
import { DispatchRejected, isDispatchRejection, routeBinding } from "./dispatch-policy";
import { hasResponse } from "./responses";
import { agentQuestions, phone, settings } from "./sarvam";
import type { Send } from "./sarvam-models";
import { calls, dispatchJobs, surveysTable, campaigns as table } from "./schema";
import { lockActiveSurvey } from "./survey-access";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const schedule = z
  .object({
    ...retryFields,
    id: z.uuid(),
    name: z.string().trim().min(1).max(80),
    language: z.enum(languages).optional(),
    date: z.iso.date(),
    from: time,
    to: time,
    timezone: z.enum(["Asia/Kolkata", "UTC"]).default("Asia/Kolkata"),
    phones: z
      .array(phone)
      .min(1)
      .max(recipientLimit)
      .refine((list) => new Set(list).size === list.length),
    consent: z.literal(true),
    agentBinding: z.string().optional(),
    participationFieldId: z.string().min(1).max(128).optional(),
  })
  .transform((input) => ({ ...input, ...callingWindow(input) }));
const identifier = z.string().min(1).max(256);
const cohort = z.object({
  cohort_id: identifier,
  status: z.enum(["processing", "completed", "failed"]),
  result: z.object({ rejected_records: z.number().int().nonnegative() }).nullish(),
});
const campaign = z.object({
  campaign_id: identifier,
  status: z.enum(["scheduled", "active", "paused", "cancelled", "ended"]),
});
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
export function describe(state: string, group: z.infer<typeof cohort>) {
  return (
    state +
    " · Import " +
    group.status +
    (group.result?.rejected_records ? ` · ${group.result.rejected_records} rejected` : "")
  );
}

export function campaignClient(env: NodeJS.ProcessEnv, send: Send = fetch) {
  if (env.LIVE_CALLS !== "true") return;
  const config = settings.parse(env);
  const org = encodeURIComponent(config.SARVAM_ORG_ID);
  const workspace = encodeURIComponent(config.SARVAM_WORKSPACE_ID);
  const base = `https://apps.sarvam.ai/api/scheduling/v1/orgs/${org}/workspaces/${workspace}/campaigns`;
  async function request(path: string, body?: object) {
    const response = await send(base + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: { "X-API-Key": config.SARVAM_API_KEY, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (body && isDispatchRejection(response.status)) throw new DispatchRejected();
    if (!response.ok) throw new Error("Campaign request failed");
    return response.json();
  }
  // Tie review to the actual outbound route even across deployments.
  const binding = routeBinding(config, env);
  const webhookId = env.SARVAM_CAMPAIGN_WEBHOOK_ID?.trim();
  async function inspect(providerId: string, cohortId: string) {
    const path = `/${encodeURIComponent(providerId)}`;
    const [state, group] = await Promise.all([
      request(path),
      request(`${path}/cohorts/${encodeURIComponent(cohortId)}`),
    ]);
    const current = campaign.parse(state);
    const imported = cohort.parse(group);
    if (current.campaign_id !== providerId || imported.cohort_id !== cohortId)
      throw new Error("Mismatched campaign details");
    return {
      status: current.status,
      group: imported,
      description: describe(current.status, imported),
    };
  }
  return {
    signed: !!webhookId,
    injected: send !== fetch,
    inspect,
    agent: {
      phone: config.SARVAM_AGENT_PHONE,
      version: config.SARVAM_APP_VERSION,
      binding,
      ...(env.SARVAM_TURN_TOOLS === "true" ? { turnTools: true } : {}),
    },
    async create(
      { name, start, end, from, to, timezone }: z.infer<typeof schedule>,
      token: string,
    ) {
      // Internal errors otherwise trigger independent retries, even with max_retries set to zero.
      const disabled = { enabled: false, max_retries: 1, retry_interval_minutes: 5 };
      return campaign.parse(
        await request("", {
          name,
          app_config: {
            app_id: config.SARVAM_APP_ID,
            app_type: "agent",
            app_version: config.SARVAM_APP_VERSION,
            attempts_per_second: attemptsPerSecond,
            connection_configs: [
              {
                connection_id: config.SARVAM_CONNECTION_ID,
                // Batch outbound uses a pool. Pin it to the single caller reviewed in Boli.
                phone_numbers: [config.SARVAM_AGENT_PHONE],
              },
            ],
            retry_config: {
              max_retries: 0,
              retry_on: { provider_error: disabled, internal_error: disabled },
            },
            webhook_config: {
              ...(webhookId
                ? { webhook_id: webhookId }
                : { url: `${config.PUBLIC_URL}/api/sarvam/campaign` }),
              metadata: { token },
            },
          },
          start_timestamp: start.toISOString(),
          end_timestamp: end.toISOString(),
          allowed_schedule: {
            allowed_start_time: from,
            allowed_end_time: to,
            timezone,
            allowed_days: [
              start.toLocaleDateString("en-US", { weekday: "long", timeZone: timezone }),
            ],
          },
        }),
      );
    },
    async upload(
      providerId: string,
      survey: Survey,
      phones: string[],
      runs?: string[],
      jobId?: string,
    ) {
      if (runs && runs.length !== phones.length) throw new Error("Recipient mismatch");
      const app_variables = {
        survey_title: survey.title,
        survey_questions: JSON.stringify(agentQuestions(survey)),
      };
      return cohort.parse(
        await request(`/${encodeURIComponent(providerId)}/cohorts/stream`, {
          name: `boli-${jobId ?? crypto.randomUUID()}`,
          users: phones.map((user_phone_number, i) => ({
            user_phone_number,
            user_identifier: runs?.[i] ?? crypto.randomUUID(),
            app_variables:
              env.SARVAM_TURN_TOOLS === "true" && runs?.[i]
                ? { ...app_variables, boli_run_id: runs[i] }
                : app_variables,
            app_overrides: callOverrides(survey.language),
          })),
        }),
      );
    },
    async status(providerId: string, cohortId: string) {
      return (await inspect(providerId, cohortId)).description;
    },
  };
}

export function campaignRoutes(
  db: Database,
  resolve: (
    uid: string,
  ) => Promise<{ client?: ReturnType<typeof campaignClient>; dispatch?: DispatchConfig }>,
) {
  const api = new Hono<{
    Variables: { userId: string; survey: Survey; route: Awaited<ReturnType<typeof resolve>> };
  }>();
  const path = "/workspace/surveys/:id/campaigns";
  api.use(path, async (c, next) => {
    const route = await resolve(c.get("userId"));
    c.set("route", route);
    if (!route.client) return c.json({ error: "Campaigns are disabled." }, 403);
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "Invalid survey." }, 400);
    const [survey] = await db
      .select()
      .from(surveysTable)
      .where(
        and(
          eq(surveysTable.id, id.data),
          eq(surveysTable.ownerId, c.get("userId")),
          c.req.method === "POST" ? isNull(surveysTable.deletedAt) : undefined,
        ),
      );
    if (!survey) return c.json({ error: "Survey not found." }, 404);
    c.set("survey", survey);
    await next();
  });
  // Historical results remain available when live calling is turned off.
  const history = (owner: string, surveyId?: string) =>
    db
      .select({
        id: table.id,
        surveyId: table.surveyId,
        surveyLanguage: table.surveyLanguage,
        name: table.name,
        status: table.status,
        start: table.start,
        end: table.end,
        recipients: table.recipients,
        state: dispatchJobs.state,
        phase: dispatchJobs.phase,
        reason: dispatchJobs.reason,
        importStatus: dispatchJobs.importStatus,
        rejectedRecords: dispatchJobs.rejectedRecords,
        agentVersion: table.agentVersion,
        attempts: sql<number>`count(${calls.id})::int`.as("attempts"),
        connected:
          sql<number>`count(${calls.id}) filter (where ${calls.status} = 'connected')::int`.as(
            "connected",
          ),
        responses: sql<number>`count(${calls.id}) filter (where ${hasResponse})::int`.as(
          "responses",
        ),
        completed:
          sql<number>`count(${calls.id}) filter (where ${hasResponse} and ${calls.quality}='complete')::int`.as(
            "completed",
          ),
        partial:
          sql<number>`count(${calls.id}) filter (where ${hasResponse} and ${calls.quality}='partial')::int`.as(
            "partial",
          ),
      })
      .from(table)
      .innerJoin(surveysTable, eq(table.surveyId, surveysTable.id))
      .leftJoin(
        dispatchJobs,
        and(
          eq(dispatchJobs.id, table.id),
          eq(dispatchJobs.kind, "campaign"),
          eq(dispatchJobs.surveyId, table.surveyId),
        ),
      )
      .leftJoin(
        calls,
        and(
          eq(reportingCampaign, table.id),
          eq(calls.surveyId, table.surveyId),
          eq(calls.mode, "phone"),
        ),
      )
      .where(
        and(eq(surveysTable.ownerId, owner), surveyId ? eq(table.surveyId, surveyId) : undefined),
      )
      .groupBy(table.id, dispatchJobs.id)
      .orderBy(desc(table.createdAt));
  api.get("/workspace/campaigns", async (c) => {
    c.header("Cache-Control", "private, no-store");
    return c.json(await history(c.get("userId")));
  });
  api.get(path, async (c) => {
    c.header("Cache-Control", "private, no-store");
    const list = await history(c.get("userId"), c.get("survey").id);
    if (c.req.query("details") === "true") {
      const { client, dispatch } = c.get("route");
      return c.json({ agent: client?.agent, campaigns: list, closeIST: dispatch?.to });
    }
    return c.json(list);
  });
  api.post(path, async (c) => {
    const { client, dispatch } = c.get("route");
    if (!client) return c.json({ error: "Campaigns disabled." }, 403);
    const body = await c.req.json().catch(() => null);
    const original = c.get("survey");
    const check = z.object({ check: z.uuid() }).strict().safeParse(body);
    if (check.success) {
      const where = and(eq(table.id, check.data.check), eq(table.surveyId, original.id));
      const [row] = await db.select().from(table).where(where);
      if (row && dispatch) {
        const [job] = await db
          .select({ id: dispatchJobs.id })
          .from(dispatchJobs)
          .where(eq(dispatchJobs.id, row.id));
        if (job) {
          await db
            .update(dispatchJobs)
            .set({ dueAt: new Date() })
            .where(
              and(
                eq(dispatchJobs.id, row.id),
                eq(dispatchJobs.phase, "poll"),
                eq(dispatchJobs.state, "queued"),
              ),
            );
          return c.json({ status: row.status });
        }
      }
      if (!row?.providerId || !row.cohortId)
        return c.json({ error: "Check the campaign directly in Sarvam." }, 409);
      try {
        const status = await client.status(row.providerId, row.cohortId);
        await db.update(table).set({ status }).where(where);
        return c.json({ status });
      } catch {
        return c.json({ error: "Could not refresh campaign status." }, 502);
      }
    }
    const parsed = schedule.safeParse(body);
    if (!parsed.success)
      return c.json(
        {
          error:
            "Check the campaign name, date, time zone, consent and up to 1,000 unique international numbers.",
        },
        400,
      );
    const survey = surveyVersion(original, parsed.data.language);
    if (!survey) return c.json({ error: "Invalid survey." }, 400);
    if (!hasCalling(survey.language))
      return c.json({ error: "Sarvam Voice Agents cannot call in this survey language." }, 400);
    if (!phoneCompatible(survey.fields))
      return c.json({ error: "Device inputs cannot be collected over the phone." }, 400);
    const reviewed = z.object({ agentBinding: z.literal(client.agent.binding) }).safeParse(body);
    if (!reviewed.success)
      return c.json(
        {
          error:
            "The calling setup changed. Reopen Call campaigns and review the caller and agent again.",
        },
        409,
      );
    if (dispatch) return queueCampaign(c, db, dispatch, survey, parsed.data);
    if (parsed.data.maxRetries)
      return c.json({ error: "Retries require the dispatch worker." }, 503);
    if (!client.injected) return c.json({ error: "The dispatch worker is not configured." }, 503);
    const { id, name, start, end, phones } = parsed.data;
    const timingError = windowError(start, end, phones.length);
    if (timingError) return c.json({ error: timingError }, 400);
    const token = randomBytes(32).toString("hex");
    const reserved = await db.transaction(async (tx) => {
      if (!(await lockActiveSurvey(tx, c.get("userId"), survey.id))) return;
      return tx
        .insert(table)
        .values({
          id,
          name,
          start,
          end,
          surveyId: survey.id,
          surveyLanguage: survey.language,
          recipients: phones.length,
          agentVersion: client.agent.version,
          signed: client.signed,
          status: "pending",
          callbackHash: digest(token),
        })
        .onConflictDoNothing()
        .returning({ id: table.id });
    });
    if (!reserved) return c.json({ error: "Survey not found." }, 404);
    if (!reserved.length) return c.json({ error: "Campaign already submitted." }, 409);
    const where = eq(table.id, id);
    try {
      const state = await client.create(parsed.data, token);
      await db.update(table).set({ providerId: state.campaign_id }).where(where);
      const group = await client.upload(state.campaign_id, survey, phones);
      const status = describe(state.status, group);
      await db.update(table).set({ cohortId: group.cohort_id, status }).where(where);
      return c.json({ id, status }, 202);
    } catch {
      await db.update(table).set({ status: "unknown" }).where(where);
      return c.json(
        { error: "Delivery uncertain. Check Sarvam before submitting another campaign." },
        502,
      );
    }
  });
  return api;
}
