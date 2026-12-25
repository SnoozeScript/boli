import { z } from "zod";
import type { Survey } from "../shared";

export const phone = z.string().regex(/^\+[1-9]\d{7,14}$/);
const settings = z.object({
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
              survey_questions: JSON.stringify(survey.questions),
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
