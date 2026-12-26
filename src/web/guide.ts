import { pages, type Screen } from "../assistant-pages";
import type { Form } from "../builder";

const modelHelp =
  "Open AI models and choose Sarvam Token Factory. Enter a Models subscription key, save the DeepSeek preset and choose it under Assistant model. Choose a Sarvam profile under Voice & translation separately. Keep API keys out of chat.";
const surveyTest =
  "In the builder, open Test. Start a voice test and allow microphone access, or choose Test with text. Reply naturally and try both sides of a branch. Save the survey before saving a test response.";
export function guide(screen: Screen, form: Form, message: string) {
  const ask = message.trim().toLowerCase();
  if (/custom|endpoint/.test(ask))
    return "In AI models, choose Add model and select Custom endpoint. Enter a public HTTPS base URL and bearer key. Load models or enter the model ID. Choose a model that supports JSON output for drafting.";
  if (/translat|multiling|another language/.test(ask) && screen !== "AI models")
    return "Choose a Sarvam key under AI models → Voice & translation. Finish the survey, then open Tools → Translate survey. Review each translation and save a copy per language. Branches keep their original question IDs.";
  if (/logic|skip|branch|condition/.test(ask))
    return "Select a follow-up question and open Logic. Add an Ask if rule referencing an earlier answer. For example, ask about delays only if collection time is greater than 30. Use Flow to check the link, then test both paths.";
  if (/responses?|answers?|results?/.test(ask) && !/collect more/.test(ask))
    return pages.Responses.description;
  if (/schedule|campaign|before call|collect more|outbound/.test(ask))
    return "Check consent and test each branch first. Use Tools → Agent setup to configure Sarvam. As the calling operator, open a saved survey → Tools → Call campaigns. Review the list, language, caller and time window before confirming any charges.";
  if (/test|preview|rehears/.test(ask)) return surveyTest;
  if (/deepseek|model|voice|key|sarvam|assistant/.test(ask)) return modelHelp;
  if (/draft|generate|write|create.*for/.test(ask))
    return (
      "Switch to Draft to generate a proposal, then review it before applying. Drafting needs a configured model or supported on-device AI. " +
      modelHelp
    );
  if (/start|new survey/.test(ask))
    return "Choose New survey in Surveys, enter a title and pick the call language. Add a consent question and a short follow-up. Use Logic to end on refusal, then open Test before saving.";
  if (screen === "Builder") {
    const written = form.fields.filter((f) => f.text.trim());
    const conditions = written.filter(
      (f) => f.rules.length || f.routes?.length || f.groups?.length,
    );
    const next = !form.title.trim()
      ? "Add a title so you can find this survey later."
      : written.length !== form.fields.length
        ? "Complete or remove the blank questions before saving."
        : !conditions.length
          ? "Consider ending the call if the person declines consent."
          : "Test each branch with both matching and non-matching replies.";
    return `${form.title.trim() || "Untitled survey"} · ${form.language}\n${written.length} of ${form.fields.length} questions written. ${conditions.length} with conditions or routes.\n\n${next}\n\n${pages.Builder.description}`;
  }
  return (
    pages[screen].description +
    "\n\nThis built-in guide explains Boli’s controls. For open-ended questions, connect a model in AI models."
  );
}
