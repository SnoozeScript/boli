import { z } from "zod";
import {
  type Answer,
  answerError,
  arrayAnswer,
  choices,
  displayAnswer,
  type Field,
  mapRules,
  numeric,
  walk,
} from "../builder";
import type { Survey } from "../shared";

export const phone = z.string().regex(/^\+[1-9]\d{7,14}$/);
export const settings = z.object({
  PUBLIC_URL: z.url({ protocol: /^https$/ }).refine((url) => new URL(url).origin === url),
  SARVAM_API_KEY: z.string().min(1),
  SARVAM_ORG_ID: z.string().min(1),
  SARVAM_WORKSPACE_ID: z.string().min(1),
  SARVAM_APP_ID: z.string().min(1),
  SARVAM_APP_VERSION: z.coerce.number().int().positive(),
  SARVAM_CONNECTION_ID: z.string().min(1),
  SARVAM_AGENT_PHONE: phone,
});

export const resultSchema = z.object({
  attempt_id: z.string().min(1).max(256),
  status: z.enum(["connected", "no_answer", "busy", "failed"]),
  webhook_config: z.object({ metadata: z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }) }),
  final_agent_variables: z.record(z.string(), z.unknown()).nullish(),
});

export function agentQuestions(survey: Survey) {
  const fields = survey.fields;
  if (
    !fields ||
    fields.every(
      (f) =>
        f.kind === "text" &&
        !f.required &&
        !f.rules.length &&
        !f.groups?.length &&
        !f.routes?.length &&
        !f.checks?.length &&
        !f.requiredIf &&
        !f.sectionIf &&
        !f.hint &&
        !f.guidance &&
        !f.section &&
        !f.defaultValue,
    )
  )
    return survey.questions;
  const slot = (id: string) =>
    id === "@end" ? "end" : `answer_${fields.findIndex((f) => f.id === id) + 1}`;
  return fields.map((f, i) => {
    const mapped = mapRules(f, (r) => ({
      ...r,
      source: slot(r.source),
      reference: r.reference && slot(r.reference),
    }));
    const encode = (r: Field["rules"][number]) => {
      const { source, ...rest } = r;
      return { slot: source, ...rest };
    };
    const group = (g: { rules: Field["rules"]; match: Field["match"] }) => ({
      match: g.match,
      rules: g.rules.map(encode),
    });
    return {
      slot: `answer_${i + 1}`,
      question: f.text,
      type: f.kind,
      required: f.required,
      spokenOptions: f.spokenOptions,
      options: f.options.length ? f.options : undefined,
      min: f.min,
      max: f.max,
      step: f.step,
      rows: f.rows,
      other: f.other,
      section: f.section,
      hint: f.hint,
      guidance: f.guidance,
      defaultValue: f.defaultValue,
      requiredMessage: f.requiredMessage,
      invalidMessage: f.invalidMessage,
      calculation: f.calculation && { ...f.calculation, sources: f.calculation.sources.map(slot) },
      sectionIf: mapped.sectionIf && group(mapped.sectionIf),
      requiredIf: mapped.requiredIf && group(mapped.requiredIf),
      checks: mapped.checks?.map(encode),
      checkMatch: f.checkMatch,
      askIf:
        f.rules.length || f.groups?.length
          ? { ...group(mapped), groups: mapped.groups?.map(group) }
          : undefined,
      routes: mapped.routes?.map((r) => ({
        ...group(r),
        groups: r.groups?.map(group),
        to: slot(r.to),
      })),
    };
  });
}

function selectedAnswers(text: string) {
  try {
    return z.array(z.string()).parse(JSON.parse(text));
  } catch {
    return [text];
  }
}

// Resolve conditions in question order. A hidden answer cannot unlock a later question.
export function collectAnswers(
  survey: { questions: string[]; fields: Field[] | null },
  variables: Record<string, unknown> | null | undefined,
) {
  const fields = survey.fields;
  const read = (i: number) => {
    const raw = variables?.[`answer_${i + 1}`];
    const kind = fields?.[i]?.kind;
    if (kind === "yesno" && typeof raw === "boolean") return raw ? "Yes" : "No";
    if (kind && numeric(kind) && typeof raw === "number" && Number.isFinite(raw))
      return String(raw);
    if (
      kind &&
      arrayAnswer(kind) &&
      Array.isArray(raw) &&
      raw.length <= 11 &&
      raw.every((v) => typeof v === "string" || (kind === "score" && typeof v === "number"))
    )
      return JSON.stringify(raw.map(String));
    return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 2000) : "";
  };
  if (!fields) return survey.questions.map((_, i) => read(i) || null);
  const provided = new Map<string, Answer>();
  for (let i = 0; i < fields.length; i++) {
    const { current: f, answers } = walk(fields, provided);
    if (!f) break;
    const raw = read(fields.indexOf(f));
    const index = f.spokenOptions?.indexOf(raw) ?? -1;
    const text = index >= 0 ? (choices(f)[index] ?? raw) : raw;
    const candidate = arrayAnswer(f.kind) && text ? selectedAnswers(text) : text;
    provided.set(
      f.id,
      f.kind === "note" || answerError(f, candidate, answers, fields) ? "" : candidate,
    );
  }
  const { answers } = walk(fields, provided);
  return fields.map((f) => displayAnswer(f, answers.get(f.id) ?? "") || null);
}

export type Dial = (survey: Survey, recipient: string, token: string) => Promise<string>;
export function sarvam(env: NodeJS.ProcessEnv, request: typeof fetch = fetch): Dial | undefined {
  if (env.LIVE_CALLS !== "true") return;
  const config = settings.parse(env);
  const org = encodeURIComponent(config.SARVAM_ORG_ID);
  const workspace = encodeURIComponent(config.SARVAM_WORKSPACE_ID);
  return async (survey, recipient, token) => {
    const response = await request(
      `https://apps.sarvam.ai/api/outbounds/v1/orgs/${org}/workspaces/${workspace}/outbounds`,
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        headers: { "Content-Type": "application/json", "X-API-Key": config.SARVAM_API_KEY },
        body: JSON.stringify({
          app_config: {
            app_id: config.SARVAM_APP_ID,
            app_version: config.SARVAM_APP_VERSION,
            connection_config: {
              connection_id: config.SARVAM_CONNECTION_ID,
              agent_phone_number: config.SARVAM_AGENT_PHONE,
            },
            app_overrides: { initial_language_name: survey.language },
            agent_variables: {
              survey_title: survey.title,
              survey_questions: JSON.stringify(agentQuestions(survey)),
            },
          },
          user_config: { user_phone_number: recipient },
          webhook_config: { url: `${config.PUBLIC_URL}/api/sarvam/result`, metadata: { token } },
        }),
      },
    );
    if (!response.ok) throw new Error("Sarvam request unsuccessful");
    return z.object({ attempt_id: z.string().min(1) }).parse(await response.json()).attempt_id;
  };
}
