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

import { Languages } from "lucide-react";
import { useEffect, useState } from "react";
import { type Form, toForm } from "../../builder";
import { type Language, type Survey, surveyVersion } from "../../shared";
import { useTranslation } from "../Language";
import { TranslatedSurvey, translateSurvey } from "./TranslatedSurvey";

export function CampaignTranslation({
  original,
  target,
  enabled,
  busy,
  setBusy,
  request,
  onSurvey,
}: {
  original: Survey;
  target: Language;
  enabled: boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  request: <T>(path: string, body?: unknown) => Promise<T>;
  onSurvey: (survey: Survey) => void;
}) {
  const t = useTranslation();
  // Keep previews across language changes, so returning to one does not incur another charge.
  const [previews, setPreviews] = useState<Partial<Record<Language, Form>>>({});
  const preview = previews[target];
  const version = surveyVersion(original, target);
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
        const saved = await request<Survey>(`surveys/${original.id}/translations`, {
          translations: [preview],
        });
        if (saved.id !== original.id || !surveyVersion(saved, target))
          throw new Error("Could not complete request.");
        if (!controller.signal.aborted) onSurvey(saved);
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
  if (version)
    return (
      <small className="campaign-copy" role="status">
        {t("Saved")} · <bdi>{version.title}</bdi>
      </small>
    );
  if (!enabled)
    return (
      <div className="campaign-setup">
        {t("Add a Sarvam model to enable voice and translation.")}{" "}
        <a href="/models" className="return-link">
          {t("Set up AI models")}
        </a>
      </div>
    );
  return (
    <div className="campaign-translation">
      {preview ? (
        <TranslatedSurvey source={toForm(original)} result={preview} />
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
            t("Save")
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
