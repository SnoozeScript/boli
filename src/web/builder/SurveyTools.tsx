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

import { CircleCheck, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { automatic, type Form, privateField } from "../../builder";
import type { AnalysisModel } from "../../shared";
import { hasCalling, type Language, languages } from "../../shared";
import { previewParts, type Report } from "../../voice-survey";
import { Dropdown } from "../Dropdown";
import { useInterfaceLanguage, useTranslation } from "../Language";
import { Dialog } from "./Dialog";
import { spokenLabels } from "./labels";
import { TranslatedSurvey, translateSurvey } from "./TranslatedSurvey";
import { demo } from "./voice";

function useJob() {
  const t = useTranslation();

  const job = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => job.current?.abort(), []);
  async function run(fn: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    const current = new AbortController();
    job.current = current;
    setBusy(true);
    setError("");
    try {
      await fn(current.signal);
    } catch (e) {
      if (!current.signal.aborted)
        setError(e instanceof Error ? e.message : "Could not complete request.");
    } finally {
      if (!current.signal.aborted) setBusy(false);
    }
  }
  return { busy, run, alert: error && <p role="alert">{t(error)}</p> };
}
type Props = { form: Form; close: () => void };

export function TranslationProgress({
  active,
  fraction,
  completed,
  total,
  failed,
}: {
  active?: Language;
  fraction: number;
  completed: number;
  total: number;
  failed: number;
}) {
  const t = useTranslation();
  const value = ((completed + fraction) / total) * 10;
  return (
    <div className="translation-progress" data-failed={failed > 0 && !active}>
      <small role="status" aria-atomic="true">
        {active ? (
          <>
            <LoaderCircle aria-hidden="true" />
            {t("Translating into")} {t(active)}…
          </>
        ) : (
          <>
            {!failed && <CircleCheck aria-hidden="true" />}
            {t(failed ? "Translation" : "Completed")}
          </>
        )}
        <bdi dir="ltr">
          {completed}/{total}
        </bdi>
        {failed > 0 && (
          <strong>
            {failed} {t("failed")}
          </strong>
        )}
      </small>
      <div
        role="progressbar"
        aria-label={t("Survey translation")}
        aria-valuemin={0}
        aria-valuemax={10}
        aria-valuenow={Math.floor(value * 100) / 100}
      >
        {Array.from({ length: 10 }, (_, index) => (
          <span key={String(index + 1)}>
            <i style={{ width: `${Math.min(1, Math.max(0, value - index)) * 100}%` }} />
          </span>
        ))}
      </div>
    </div>
  );
}

export function Translation({
  form,
  close,
  save,
  stored = [],
  initialTarget,
  saveLabel,
  enabled,
}: Props & {
  save: (versions: Form[]) => Promise<void>;
  stored?: Form[];
  initialTarget?: Language;
  saveLabel: string;
  enabled: boolean;
}) {
  const t = useTranslation();

  const available = [form.language, ...stored.map((version) => version.language)];
  const choices = languages.filter((l) => !available.includes(l));
  const [targets, setTargets] = useState<Language[]>(
    initialTarget && choices.includes(initialTarget) ? [initialTarget] : [],
  );
  const [review, setReview] = useState<Language>();
  const [progress, setProgress] = useState<{ language: Language; fraction: number }>();
  const [results, setResults] = useState<Partial<Record<Language, Form>>>({});
  const [failures, setFailures] = useState<Partial<Record<Language, string>>>({});
  const { busy, run, alert } = useJob();
  const single = targets.length === 1 ? targets[0] : undefined;
  const result = review && results[review];
  const remaining = targets.filter((l) => !results[l]);
  const ready = targets.flatMap((language) => results[language] ?? []);
  const saving = busy && !progress;
  const all = choices.length === targets.length;

  // Always translate from the original and reuse successful previews on retry.
  function translate() {
    const first = remaining[0] ?? targets[0];
    if (!first || busy) return;
    setReview(first);
    if (!remaining.length) return;
    run(async (signal) => {
      setFailures({});
      for (const language of remaining) {
        if (signal.aborted) return;
        setProgress({ language, fraction: 0 });
        try {
          const translated = await translateSurvey(form, language, signal, (fraction) => {
            if (!signal.aborted) setProgress({ language, fraction });
          });
          if (signal.aborted) return;
          setResults((prev) => ({ ...prev, [language]: translated }));
        } catch (e) {
          if (signal.aborted) return;
          setFailures((prev) => ({
            ...prev,
            [language]: e instanceof Error ? e.message : "Could not translate this version.",
          }));
        }
      }
      setProgress(undefined);
    });
  }

  if (!enabled)
    return (
      <Dialog title={t("Translate survey")} close={close}>
        <p>{t("Add a Sarvam model to enable voice and translation.")}</p>
        <div className="dialog-actions">
          <button type="button" onClick={close}>
            {t("Cancel")}
          </button>
          <a className="return-link" href="/models">
            {t("Set up AI models")}
          </a>
        </div>
      </Dialog>
    );
  return (
    <Dialog
      guide="translation"
      title={t(review ? "Review translations" : "Translate survey")}
      close={close}
      pending={saving}
    >
      {!review ? (
        <div className="translation-picker">
          <small>
            {t("Survey language")} · {t(form.language)}
          </small>
          {stored.length > 0 && (
            <small>
              {t("Saved")} · {stored.map(({ language }) => t(language)).join(", ")}
            </small>
          )}
          <div className="translation-toolbar">
            <b aria-live="polite">
              {t("Translate to")} · {targets.length}/{choices.length}
            </b>
            <button className="plain" type="button" onClick={() => setTargets(all ? [] : choices)}>
              {t(all ? "Clear all" : "Select all")}
            </button>
          </div>
          <div className="translation-languages">
            {[true, false]
              .filter((callable) => choices.some((language) => hasCalling(language) === callable))
              .map((callable) => (
                <fieldset key={String(callable)}>
                  <legend>{t(callable ? "Voice Agents" : "Translation and transcription")}</legend>
                  {choices
                    .filter((l) => hasCalling(l) === callable)
                    .map((l) => (
                      <label key={l}>
                        <input
                          type="checkbox"
                          checked={targets.includes(l)}
                          onChange={() =>
                            setTargets((previous) =>
                              previous.includes(l)
                                ? previous.filter((item) => item !== l)
                                : [...previous, l],
                            )
                          }
                        />
                        {t(l)}
                        {results[l] && " ✓"}
                      </label>
                    ))}
                </fieldset>
              ))}
          </div>
          {(!targets.length || remaining.length > 0) && (
            <small>{t("Model charges may apply.")}</small>
          )}
          <div className="dialog-actions">
            <button type="button" onClick={close}>
              {t("Cancel")}
            </button>
            <button type="button" className="cta" disabled={!targets.length} onClick={translate}>
              {targets.length && !remaining.length ? t("Review translations") : t("Translate")}
              {remaining.length > 1 && ` · ${remaining.length}`}
            </button>
          </div>
        </div>
      ) : (
        <div className="translation-review">
          <div className="translation-toolbar">
            {single ? (
              <b>
                {t(form.language)} → {t(single)}
              </b>
            ) : (
              <Dropdown
                aria-label={t("Languages")}
                disabled={saving}
                options={targets.map((l) => ({
                  value: l,
                  label: t(l) + (results[l] ? " ✓" : failures[l] ? " !" : " …"),
                }))}
                value={review}
                onValueChange={(l) => setReview(l as Language)}
              />
            )}
            <button
              type="button"
              className="plain"
              disabled={busy}
              onClick={() => setReview(undefined)}
            >
              {t("Choose languages")}
            </button>
          </div>
          <TranslationProgress
            active={progress?.language}
            fraction={progress?.fraction ?? 0}
            completed={targets.length - remaining.length}
            total={targets.length}
            failed={targets.filter((language) => failures[language]).length}
          />
          {failures[review] && <p role="alert">{t(failures[review])}</p>}
          {!progress && remaining.length > 0 && ready.length > 0 && (
            <small>
              {t("Available")} · {ready.map(({ language }) => t(language)).join(", ")}
            </small>
          )}
          {result && <TranslatedSurvey key={review} source={form} result={result} />}
          {!hasCalling(review) && (
            <small>{t("Voice Agents does not support calls in this language.")}</small>
          )}
          {alert}
          <div className="dialog-actions">
            {!busy && (
              <button type="button" className="plain" onClick={close}>
                {t("Cancel")}
              </button>
            )}
            {!!remaining.length && !progress && (
              <button
                type="button"
                className={ready.length ? "" : "cta"}
                disabled={busy}
                onClick={translate}
              >
                {t("Retry failed")} · {remaining.length}
              </button>
            )}
            {!!ready.length && !progress && (
              <button
                type="button"
                className="cta"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await save(ready);
                    close();
                  })
                }
              >
                {saving ? t("Saving…") : `${t(saveLabel)} · ${ready.length}`}
              </button>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function AudioPreview({ form, close }: Props) {
  const t = useTranslation();

  const parts = form.fields.flatMap((f, i) =>
    automatic(f.kind)
      ? []
      : previewParts(f, [...(f.rows ?? []), ...spokenLabels(f, form.language)]).map((text) => ({
          text,
          number: i + 1,
        })),
  );
  const { busy, run, alert } = useJob();
  const urls = useRef<string[]>([]);
  const [clips, setClips] = useState<{ url: string; warnings: number; id: string | null }[]>([]);
  useEffect(
    () => () => {
      for (const url of urls.current) URL.revokeObjectURL(url);
    },
    [],
  );
  function generate() {
    run(async (signal) => {
      for (const part of parts.slice(clips.length)) {
        const response = await demo(
          "speak",
          JSON.stringify({ language: form.language, pro: true, text: part.text }),
          signal,
        );
        const blob = await response.blob();
        if (signal.aborted) return;
        const url = URL.createObjectURL(blob);
        urls.current.push(url);
        setClips((old) => [
          ...old,
          {
            url,
            warnings: Number(response.headers.get("X-Voice-Warnings")),
            id: response.headers.get("X-Voice-Request"),
          },
        ]);
      }
    });
  }
  return (
    <Dialog guide="audio" title={t("Questionnaire audio")} close={close}>
      <p>
        {t("Generate")} {parts.length} {"MP3"} {parts.length === 1 ? t("clip") : t("clips")}{" "}
        {t("in")} {t(form.language)}{" "}
        {t(
          "with your selected Bulbul voice model. Includes all conditional questions. Download clips before closing. Model charges may apply.",
        )}
      </p>
      <div className="dialog-actions">
        {clips.length < parts.length && (
          <button className="cta" type="button" onClick={generate} disabled={busy}>
            {busy
              ? `${t("Generating")} ${clips.length + 1} ${t("of")} ${parts.length}…`
              : clips.length
                ? t("Resume")
                : t("Generate audio")}
          </button>
        )}
      </div>
      {alert}
      {clips.map(({ url, warnings, id }, i) => (
        <div className="clip" key={url}>
          <strong id={`transcript-${i}`}>
            Q{parts[i]?.number} · {parts[i]?.text}
          </strong>
          {/* biome-ignore lint/a11y/useMediaCaption: Each audio-only prompt has a visible text transcript immediately before it. */}
          <audio
            aria-label={`${t("Prompt")} ${i + 1}`}
            aria-describedby={`transcript-${i}`}
            src={url}
            controls
          />
          <a className="return-link" download={`boli-${i + 1}.mp3`} href={url}>
            {t("Download MP3")}
          </a>
          {warnings > 0 && (
            <p>
              {t("Review this audio before use. Sarvam reported")} {warnings} {t("warnings.")} {id}
            </p>
          )}
        </div>
      ))}
    </Dialog>
  );
}

export type Rows = (string | null)[][];
export function Insights({
  form,
  rows,
  selection,
}: {
  form: Form;
  rows: Rows;
  selection?: AnalysisModel;
}) {
  const t = useTranslation();

  const { busy, run, alert } = useJob();
  const outputLanguage = useInterfaceLanguage();
  const [result, setResult] = useState<Report>();
  if (
    !rows.some((row) =>
      row.some((value, i) => value && form.fields[i] && !privateField(form.fields[i])),
    )
  )
    return <p>{t("No answers available for analysis.")}</p>;
  return (
    <section className="insights">
      {result ? (
        <>
          <h3>{t("Summary")}</h3>
          <p>{result.summary}</p>
          {result.findings.map((f) => (
            <p key={f.text}>
              {f.text}{" "}
              <small>
                {t("Responses")} {f.rows.join(", ")}
              </small>
            </p>
          ))}
          <h3>{t("Extracted answers")}</h3>
          {result.answers.map((row, i) => (
            <details key={String(i + 1)}>
              <summary>
                {t("Response")} {i + 1}
              </summary>
              {row.map(
                (a, j) =>
                  a && (
                    <p key={form.fields[j]?.id}>
                      {form.fields[j]?.text}
                      <strong>{a}</strong>
                      <small>
                        {t("Original ·")} {rows[i]?.[j]}
                      </small>
                    </p>
                  ),
              )}
            </details>
          ))}
        </>
      ) : (
        <>
          <p>
            {t("Send")} {rows.length} {rows.length === 1 ? t("response") : t("responses")} {t("to")}{" "}
            {selection ? `${selection.model} ${t("at")} ${selection.host}` : "Sarvam"}{" "}
            {t(
              "for analysis. Phone and email fields are excluded. Free text may contain personal details. Model charges may apply.",
            )}
          </p>
          <button
            className="cta"
            type="button"
            disabled={busy}
            onClick={() =>
              run(async (signal) =>
                setResult(
                  await (
                    await demo(
                      "report",
                      JSON.stringify({ form, rows, selection, outputLanguage }),
                      signal,
                    )
                  ).json(),
                ),
              )
            }
          >
            {busy ? t("Analyzing…") : t("Generate insights")}
          </button>
        </>
      )}
      {alert}
    </section>
  );
}
