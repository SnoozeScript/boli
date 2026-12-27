import { decimalDigits } from "../language";
import type { sarvamModels } from "./sarvam-models";
import type { TurnDecision } from "./turns-engine";

type Speech = Pick<ReturnType<typeof sarvamModels>, "translatePrompt">;
export type ResolveSpeech = (surveyId: string) => Promise<Speech | undefined>;

function numbers(text: string) {
  return decimalDigits(text).match(/\d+/g)?.join(" ");
}

// Share translations of the same survey wording across a cohort. Never send
// caller speech, answer history, identifiers or canonical routing data to Translate.
export function turnTranslation(resolve: ResolveSpeech) {
  const cache = new Map<string, Promise<string | undefined>>();
  return async (surveyId: string | null, decision: TurnDecision) => {
    const { language, source_language: source, prompt } = decision;
    if (!surveyId || decision.done || source === language || prompt.length > 2000) return decision;

    const key = JSON.stringify([surveyId, source, language, prompt]);
    let work = cache.get(key);
    if (!work) {
      // Bound the added delay. The voice agent can translate the original
      // prompt itself if the text service is slow or unavailable.
      const signal = AbortSignal.timeout(1500);
      const request = async () => {
        const speech = await resolve(surveyId);
        if (!speech || signal.aborted) return;
        const text = await speech.translatePrompt(prompt, source, language, signal);
        if (text.trim() && text !== prompt && numbers(text) === numbers(prompt)) return text;
      };
      work = Promise.race([
        request(),
        new Promise<undefined>((done) => {
          signal.addEventListener("abort", () => done(undefined), { once: true });
        }),
      ]).catch(() => undefined);
      if (cache.size >= 256) cache.delete(cache.keys().next().value ?? "");
      cache.set(key, work);
    }
    const text = await work;
    if (!text) {
      if (cache.get(key) === work) cache.delete(key);
      return decision;
    }
    return { ...decision, prompt: text, prompt_language: language };
  };
}
