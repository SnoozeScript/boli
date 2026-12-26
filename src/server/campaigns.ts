import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { phoneCompatible } from "../builder";
import { attemptsPerSecond, callingWindow, recipientLimit, windowError } from "../campaign-plan";
import { hasCalling, type Survey } from "../shared";
import type { Database } from "./db";
import { hasResponse } from "./responses";
import { agentQuestions, collectAnswers, phone, settings } from "./sarvam";
import type { Send } from "./sarvam-models";
import { calls, surveysTable, campaigns as table } from "./schema";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const schedule = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1).max(80),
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
const variables = z.record(z.string(), z.unknown()).nullish();
const webhook = z.object({
  campaign_id: identifier,
  cohort_id: identifier,
  attempt_id: identifier,
  metadata: z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }),
  completion_status: z.enum(["completed", "partial", "failed"]),
  connectivity_status: z.enum(["connected", "no_answer", "busy", "failed"]).nullable(),
  output_agent_variables: variables,
  final_agent_variables: variables,
});
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
function describe(state: string, group: z.infer<typeof cohort>) {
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
    if (!response.ok) throw new Error("Campaign request failed");
    return response.json();
  }
  // Tie review to the actual outbound route even across deployments.
  const binding = digest(
    JSON.stringify([
      config.SARVAM_ORG_ID,
      config.SARVAM_WORKSPACE_ID,
      config.SARVAM_APP_ID,
      config.SARVAM_APP_VERSION,
      config.SARVAM_CONNECTION_ID,
      config.SARVAM_AGENT_PHONE,
    ]),
  );
  return {
    agent: { phone: config.SARVAM_AGENT_PHONE, version: config.SARVAM_APP_VERSION, binding },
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
              url: `${config.PUBLIC_URL}/api/sarvam/campaign`,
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
    async upload(providerId: string, survey: Survey, phones: string[]) {
      const app_variables = {
        survey_title: survey.title,
        survey_questions: JSON.stringify(agentQuestions(survey)),
      };
      return cohort.parse(
        await request(`/${encodeURIComponent(providerId)}/cohorts/stream`, {
          name: `boli-${crypto.randomUUID()}`,
          users: phones.map((user_phone_number) => ({
            user_phone_number,
            user_identifier: crypto.randomUUID(),
            app_variables,
            app_overrides: { initial_language_name: survey.language },
          })),
        }),
      );
    },
    async status(providerId: string, cohortId: string) {
      const path = `/${encodeURIComponent(providerId)}`;
      const [state, group] = await Promise.all([
        request(path),
        request(`${path}/cohorts/${encodeURIComponent(cohortId)}`),
      ]);
      const current = campaign.parse(state);
      const imported = cohort.parse(group);
      if (current.campaign_id !== providerId || imported.cohort_id !== cohortId)
        throw new Error("Mismatched campaign details");
      return describe(current.status, imported);
    },
  };
}

export function campaignRoutes(
  db: Database,
  operator?: string,
  client?: ReturnType<typeof campaignClient>,
) {
  const api = new Hono<{ Variables: { userId: string; survey: Survey } }>();
  const path = "/workspace/surveys/:id/campaigns";
  api.use(path, async (c, next) => {
    if (!client || operator !== c.get("userId"))
      return c.json({ error: "Campaigns are disabled." }, 403);
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "Invalid survey." }, 400);
    const [survey] = await db
      .select()
      .from(surveysTable)
      .where(and(eq(surveysTable.id, id.data), eq(surveysTable.ownerId, operator)));
    if (!survey) return c.json({ error: "Survey not found." }, 404);
    c.set("survey", survey);
    await next();
  });
  api.get(path, async (c) => {
    c.header("Cache-Control", "private, no-store");
    const list = await db
      .select({
        id: table.id,
        name: table.name,
        status: table.status,
        start: table.start,
        end: table.end,
        recipients: table.recipients,
        attempts: sql<number>`count(${calls.id})::int`.as("attempts"),
        connected:
          sql<number>`count(${calls.id}) filter (where ${calls.status} = 'connected')::int`.as(
            "connected",
          ),
        responses: sql<number>`count(${calls.id}) filter (where ${hasResponse})::int`.as(
          "responses",
        ),
      })
      .from(table)
      .innerJoin(surveysTable, eq(table.surveyId, surveysTable.id))
      .leftJoin(
        calls,
        and(
          eq(calls.campaignId, table.id),
          eq(calls.surveyId, table.surveyId),
          eq(calls.mode, "phone"),
        ),
      )
      .where(and(eq(table.surveyId, c.get("survey").id), eq(surveysTable.ownerId, c.get("userId"))))
      .groupBy(table.id)
      .orderBy(desc(table.createdAt));
    if (c.req.query("details") === "true") return c.json({ agent: client?.agent, campaigns: list });
    return c.json(list);
  });
  api.post(path, async (c) => {
    if (!client) return c.json({ error: "Campaigns disabled." }, 403);
    const body = await c.req.json().catch(() => null);
    const survey = c.get("survey");
    const check = z.object({ check: z.uuid() }).strict().safeParse(body);
    if (check.success) {
      const where = and(eq(table.id, check.data.check), eq(table.surveyId, survey.id));
      const [row] = await db.select().from(table).where(where);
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
    if (!hasCalling(survey.language))
      return c.json({ error: "Sarvam Voice Agents cannot call in this survey language." }, 400);
    if (!phoneCompatible(survey.fields))
      return c.json({ error: "Device inputs cannot be collected over the phone." }, 400);
    const parsed = schedule.safeParse(body);
    if (!parsed.success)
      return c.json(
        {
          error:
            "Check the campaign name, date, time zone, consent and up to 1,000 unique international numbers.",
        },
        400,
      );
    const reviewed = z.object({ agentBinding: z.literal(client.agent.binding) }).safeParse(body);
    if (!reviewed.success)
      return c.json(
        {
          error:
            "The calling setup changed. Reopen Call campaigns and review the caller and agent again.",
        },
        409,
      );
    const { id, name, start, end, phones } = parsed.data;
    const timingError = windowError(start, end, phones.length);
    if (timingError) return c.json({ error: timingError }, 400);
    const token = randomBytes(32).toString("hex");
    const reserved = await db
      .insert(table)
      .values({
        id,
        name,
        start,
        end,
        surveyId: survey.id,
        recipients: phones.length,
        status: "pending",
        callbackHash: digest(token),
      })
      .onConflictDoNothing()
      .returning({ id: table.id });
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
  api.post("/sarvam/campaign", async (c) => {
    const input = webhook.safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: "Invalid result." }, 400);
    const result = input.data;
    const [match] = await db
      .select({
        id: table.id,
        surveyId: table.surveyId,
        questions: surveysTable.questions,
        fields: surveysTable.fields,
        cohortId: table.cohortId,
      })
      .from(table)
      .innerJoin(surveysTable, eq(table.surveyId, surveysTable.id))
      .where(
        and(
          eq(table.providerId, result.campaign_id),
          eq(table.callbackHash, digest(result.metadata.token)),
        ),
      );
    if (!match || (match.cohortId && match.cohortId !== result.cohort_id))
      return c.json({ error: "Unknown campaign." }, 403);
    const status = result.connectivity_status ?? "failed";
    const answers =
      status === "connected"
        ? collectAnswers(match, {
            ...result.final_agent_variables,
            ...result.output_agent_variables,
          })
        : null;
    await db
      .insert(calls)
      .values({
        id: crypto.randomUUID(),
        campaignId: match.id,
        surveyId: match.surveyId,
        mode: "phone",
        status,
        attemptId: result.attempt_id,
        finishedAt: new Date(),
        answers,
      })
      .onConflictDoNothing();
    return c.json({ ok: true });
  });
  return api;
}
