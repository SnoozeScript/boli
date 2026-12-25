import { z } from "zod";
import { instructions, type ProposalRequest, parseProposal } from "../assistant";
import { type Send, sarvamModels } from "./sarvam-models";

const output = z.object({
  output: z.array(
    z.object({
      type: z.string(),
      content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
    }),
  ),
});

export function assistant(env: NodeJS.ProcessEnv, send: Send = fetch) {
  const key = env.BOLI_AI_API_KEY;
  const subscription = env.SARVAM_MODELS_API_KEY?.trim();
  const users = new Set(
    env.BOLI_AI_USER_IDS?.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  if ((!key && !subscription) || !users.size) return;
  const sarvam = subscription ? sarvamModels(subscription, send) : undefined;
  const provider: "Sarvam" | "OpenAI" = sarvam ? "Sarvam" : "OpenAI";
  const last = new Map<string, number>();
  return {
    provider,
    speech: sarvam,
    enabled: (id: string) => users.has(id),
    async propose(id: string, input: ProposalRequest) {
      if (!users.has(id)) throw new Error("AI is disabled");
      const now = Date.now();
      if (now - (last.get(id) ?? 0) < 10000) return null;
      last.set(id, now);
      if (sarvam) return sarvam.propose(input);
      const response = await send("https://api.openai.com/v1/responses", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(45000),
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: env.BOLI_AI_MODEL || "gpt-4.1-mini",
          store: false,
          instructions,
          input: JSON.stringify(input),
          max_output_tokens: 3500,
          text: { format: { type: "json_object" } },
        }),
      });
      if (!response.ok) throw new Error("Provider unavailable");
      const result = output.parse(await response.json());
      const raw = result.output
        .find((o) => o.type === "message")
        ?.content?.find((c) => c.type === "output_text")?.text;
      if (!raw) throw new Error("No draft returned");
      return parseProposal(raw, input.current.language);
    },
  };
}
