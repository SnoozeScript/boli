import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { phoneCompatible } from "../builder";
import type { Survey } from "../shared";
import type { Database } from "./db";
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
    phones: z
      .array(phone)
      .min(1)
      .max(1000)
      .refine((list) => new Set(list).size === list.length),
    consent: z.literal(true),
  })
  .transform((input) => ({
    ...input,
    start: new Date(`${input.date}T${input.from}:00+05:30`),
    end: new Date(`${input.date}T${input.to}:00+05:30`),
  }))
  .refine(
    ({ start, end }) => start.getTime() > Date.now() && end.getTime() - start.getTime() >= 120000,
  );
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
  return {
    async create({ name, start, end, from, to }: z.infer<typeof schedule>, token: string) {
      return campaign.parse(
        await request("", {
          name,
          app_config: {
            app_id: config.SARVAM_APP_ID,
            app_type: "agent",
            app_version: config.SARVAM_APP_VERSION,
            attempts_per_second: 1,
            connection_configs: [
              {
                connection_id: config.SARVAM_CONNECTION_ID,
                agent_phone_number: config.SARVAM_AGENT_PHONE,
              },
            ],
            retry_config: { max_retries: 0 },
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
            timezone: "Asia/Kolkata",
            allowed_days: [
              start.toLocaleDateString("en-US", { weekday: "long", timeZone: "Asia/Kolkata" }),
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
      return describe(campaign.parse(state).status, cohort.parse(group));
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
    const list = await db
      .select({
        id: table.id,
        name: table.name,
        status: table.status,
        start: table.start,
        end: table.end,
        recipients: table.recipients,
      })
      .from(table)
      .where(eq(table.surveyId, c.get("survey").id))
      .orderBy(desc(table.createdAt));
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
    if (!phoneCompatible(survey.fields))
      return c.json({ error: "Device inputs cannot be collected over the phone." }, 400);
    const parsed = schedule.safeParse(body);
    if (!parsed.success)
      return c.json(
        {
          error:
            "Check consent, unique international numbers and a future window of at least two minutes on the same day.",
        },
        400,
      );
    const { id, name, start, end, phones } = parsed.data;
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
