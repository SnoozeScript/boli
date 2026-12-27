import { Languages } from "lucide-react";
import { useEffect, useState } from "react";
import { type Form, toDraft, toForm } from "../../builder";
import type { Draft, Language, Survey } from "../../shared";
import { useTranslation } from "../Language";
import { TranslatedSurvey, translateSurvey } from "./TranslatedSurvey";

export function CampaignTranslation({
  original,
  target,
  enabled,
  copy,
  busy,
  setBusy,
  request,
  onCopy,
}: {
  original: Draft;
  target: Language;
  enabled: boolean;
  copy?: Survey;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  request: <T>(path: string, body?: unknown) => Promise<T>;
  onCopy: (survey: Survey) => void;
}) {
  const t = useTranslation();
  // Keep previews across language changes, so returning to one does not incur another charge.
  const [previews, setPreviews] = useState<Partial<Record<Language, Form>>>({});
  const preview = previews[target];
  const [error, setError] = useState("");
  const [job, setJob] = useState<AbortController>();
  useEffect(() => () => job?.abort(), [job]);
  useEffect(() => setError(""), [target]);

  async function run() {
    if (busy || job) return;
    const controller = new AbortController();
    setJob(controller);
    setBusy(true);
    setError("");
    try {
      if (preview) {
        const saved = await request<Survey>("surveys", toDraft(preview));
        if (!saved.id || saved.language !== target) throw new Error("Could not complete request.");
        if (!controller.signal.aborted) onCopy(saved);
      } else {
        const result = await translateSurvey(toForm(original), target, controller.signal);
        if (!controller.signal.aborted)
          setPreviews((previous) => ({ ...previous, [target]: result }));
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "Could not complete request.");
    } finally {
      if (!controller.signal.aborted) {
        setJob(undefined);
        setBusy(false);
      }
    }
  }

  if (target === original.language) return null;
  if (copy)
    return (
      <small className="campaign-copy" role="status">
        {t("Saved a separate survey.")} <bdi>{copy.title}</bdi>
      </small>
    );
  if (!enabled)
    return (
      <div className="campaign-setup">
        {t("Add a Sarvam model to enable voice and translation.")}{" "}
        <a href="#models" className="return-link">
          {t("Set up AI models")}
        </a>
      </div>
    );
  return (
    <div className="campaign-translation">
      {preview ? (
        <>
          <TranslatedSurvey source={toForm(original)} result={preview} />
          <small>
            {t("Save a separate copy to keep the original and its responses together.")}
          </small>
        </>
      ) : (
        <small>
          {t("Sarvam translates each language directly from")} {t(original.language)}
          {t(
            ", including choices, sections, hints and messages. Review each version before saving. Model charges may apply.",
          )}
        </small>
      )}
      {error && <p role="alert">{t(error)}</p>}
      <button type="button" className="cta" disabled={busy} onClick={run}>
        {preview ? (
          job ? (
            t("Saving…")
          ) : (
            t("Save copy")
          )
        ) : (
          <>
            <Languages aria-hidden="true" />
            {job ? t("Translating…") : t("Translate")}
          </>
        )}
      </button>
    </div>
  );
}
