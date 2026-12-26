import { useEffect, useRef, useState } from "react";
import { automatic, type Form, privateField } from "../../builder";
import type { AnalysisModel } from "../../shared";
import { hasCalling, type Language, languages } from "../../shared";
import { previewParts, type Report } from "../../voice-survey";
import { Dialog } from "./Dialog";
import { spokenLabels } from "./labels";
import { demo } from "./voice";

function useJob() {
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
  return { busy, run, alert: error && <p role="alert">{error}</p> };
}
type Props = { form: Form; close: () => void };
export function Translation({
  form,
  close,
  apply,
  saveCopy,
  initialTarget,
  enabled,
  manual,
}: Props & {
  apply: (form: Form) => void;
  saveCopy: (form: Form) => Promise<string>;
  enabled: boolean;
  initialTarget?: Language;
  manual?: (language: Language) => void;
}) {
  const choices = languages.filter((l) => l !== form.language);
  const [target, setTarget] = useState<Language>(
    initialTarget ?? (form.language === "Hindi" ? "English" : "Hindi"),
  );
  const [extras, setExtras] = useState<Language[]>([]);
  const [review, setReview] = useState<Language>();
  const [progress, setProgress] = useState<Language>();
  const [results, setResults] = useState<Partial<Record<Language, Form>>>({});
  const [failures, setFailures] = useState<Partial<Record<Language, string>>>({});
  const [saved, setSaved] = useState<Partial<Record<Language, string>>>({});
  const targets = [target, ...extras];
  const selected = review ?? target;
  const result = results[selected];
  const remaining = targets.filter((l) => !results[l]);
  const [saving, setSaving] = useState(false);
  const { busy, run, alert } = useJob();
  if (!enabled)
    return (
      <Dialog title="Change call language" close={close}>
        <p>
          Sarvam translation is unavailable for this account. Only change the call language if your
          questions are already written in {target}.
        </p>
        <div className="dialog-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          {manual && (
            <button type="button" className="cta" onClick={() => manual(target)}>
              Already written in {target}
            </button>
          )}
        </div>
      </Dialog>
    );
  return (
    <Dialog title="Translate survey" close={close} pending={saving}>
      <p>
        Sarvam translates each language directly from {form.language}, including choices, sections,
        hints and messages. Review each version before saving. Model charges may apply.
      </p>
      {!review ? (
        <>
          <label>
            Translate to
            <select
              aria-label="Translate to"
              disabled={busy}
              value={target}
              onChange={(e) => {
                const language = e.target.value as Language;
                setTarget(language);
                setExtras((current) => current.filter((l) => l !== language));
              }}
            >
              {choices.map((l) => (
                <option value={l} key={l}>
                  {l}
                  {!hasCalling(l) && " · Text only"}
                </option>
              ))}
            </select>
          </label>
          {!manual && (
            <details className="more-languages">
              <summary>Add languages {extras.length > 0 && `(${extras.length} selected)`}</summary>
              <p>Choose up to three more. Only Voice Agent languages can be scheduled.</p>
              {[true, false].map((callable) => (
                <fieldset key={String(callable)}>
                  <legend>{callable ? "Voice Agents" : "Text only"}</legend>
                  {choices
                    .filter((l) => l !== target && hasCalling(l) === callable)
                    .map((l) => (
                      <label key={l}>
                        <input
                          type="checkbox"
                          disabled={busy || (extras.length >= 3 && !extras.includes(l))}
                          checked={extras.includes(l)}
                          onChange={() =>
                            setExtras(
                              extras.includes(l)
                                ? extras.filter((item) => item !== l)
                                : [...extras, l],
                            )
                          }
                        />
                        {l}
                      </label>
                    ))}
                </fieldset>
              ))}
            </details>
          )}
        </>
      ) : (
        <>
          <div className="assist-modes language-tabs">
            {targets.map((l) => (
              <button
                type="button"
                key={l}
                aria-pressed={l === selected}
                onClick={() => setReview(l)}
                disabled={saving}
              >
                {l}
                {saved[l] ? " ✓" : failures[l] ? " !" : ""}
              </button>
            ))}
          </div>
          {progress && <p role="status">Translating into {progress}…</p>}
          {failures[selected] && <p role="alert">{failures[selected]}</p>}
          {!hasCalling(selected) && (
            <p>Text only. Sarvam Voice Agents does not support {selected} calls.</p>
          )}
        </>
      )}
      {result && (
        <>
          <h3>{result.title}</h3>
          <ol className="review">
            {result.fields.map((f) => (
              <li key={f.id}>
                {f.section && <small>{f.section}</small>}
                {f.text}
                {[f.hint, f.guidance, f.requiredMessage, f.invalidMessage, ...(f.rows ?? [])].map(
                  (v, i) => v && <small key={String(i + 1)}>{v}</small>,
                )}
                <strong>{spokenLabels(f, selected).join(" · ")}</strong>
              </li>
            ))}
          </ol>
          {saved[selected] && (
            <p role="status">
              Saved a separate survey.{" "}
              <a className="return-link" href={`#studio/${saved[selected]}`}>
                Open {selected} survey
              </a>
            </p>
          )}
          {!manual && !saved[selected] && (
            <p>Save a separate copy to keep the original and its responses together.</p>
          )}
        </>
      )}
      {alert}
      <div className="dialog-actions">
        {manual && !result && (
          <button type="button" className="plain" disabled={busy} onClick={() => manual(target)}>
            Already written in {target}
          </button>
        )}
        {result && !saved[selected] && (
          <>
            {targets.length === 1 && (
              <button
                type="button"
                disabled={busy}
                className={manual ? "cta" : "plain"}
                onClick={() => apply(result)}
              >
                Apply translation
              </button>
            )}
            {!manual && (
              <button
                type="button"
                className="cta"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    setSaving(true);
                    try {
                      const id = await saveCopy(result);
                      setSaved((prev) => ({ ...prev, [selected]: id }));
                    } finally {
                      setSaving(false);
                    }
                  })
                }
              >
                {saving ? "Saving…" : `Save ${selected} copy`}
              </button>
            )}
          </>
        )}
        {!!remaining.length && (
          <button
            className="cta"
            type="button"
            disabled={busy}
            onClick={() =>
              run(async (signal) => {
                setReview(remaining[0]);
                setFailures({});
                for (const language of remaining) {
                  setProgress(language);
                  try {
                    const translated = await (
                      await demo("translate", JSON.stringify({ form, target: language }), signal)
                    ).json();
                    setResults((prev) => ({ ...prev, [language]: translated }));
                  } catch (e) {
                    if (signal.aborted) return;
                    setFailures((prev) => ({
                      ...prev,
                      [language]:
                        e instanceof Error ? e.message : "Could not translate this version.",
                    }));
                  }
                }
                setProgress(undefined);
              })
            }
          >
            {progress
              ? "Translating…"
              : review
                ? "Retry failed"
                : extras.length
                  ? `Translate ${targets.length} languages`
                  : "Translate"}
          </button>
        )}
        {review && !busy && (
          <button type="button" onClick={close}>
            Done
          </button>
        )}
      </div>
    </Dialog>
  );
}

export function AudioPreview({ form, close }: Props) {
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
    <Dialog title="Questionnaire audio" close={close}>
      <p>
        Generate {parts.length} MP3 {parts.length === 1 ? "clip" : "clips"} in {form.language} with
        your selected Bulbul voice model. Includes all conditional questions. Download clips before
        closing. Model charges may apply.
      </p>
      <div className="dialog-actions">
        {clips.length < parts.length && (
          <button className="cta" type="button" onClick={generate} disabled={busy}>
            {busy
              ? `Generating ${clips.length + 1} of ${parts.length}…`
              : clips.length
                ? "Resume"
                : "Generate audio"}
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
            aria-label={`Prompt ${i + 1}`}
            aria-describedby={`transcript-${i}`}
            src={url}
            controls
          />
          <a className="return-link" download={`boli-${i + 1}.mp3`} href={url}>
            Download MP3
          </a>
          {warnings > 0 && (
            <p>
              Review this audio before use. Sarvam reported {warnings} warnings. {id}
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
  const { busy, run, alert } = useJob();
  const [result, setResult] = useState<Report>();
  if (
    !rows.some((row) =>
      row.some((value, i) => value && form.fields[i] && !privateField(form.fields[i])),
    )
  )
    return <p>No answers available for analysis.</p>;
  return (
    <section className="insights">
      {result ? (
        <>
          <h3>Summary</h3>
          <p>{result.summary}</p>
          {result.findings.map((f) => (
            <p key={f.text}>
              {f.text} <small>Responses {f.rows.join(", ")}</small>
            </p>
          ))}
          <h3>Extracted answers</h3>
          {result.answers.map((row, i) => (
            <details key={String(i + 1)}>
              <summary>Response {i + 1}</summary>
              {row.map(
                (a, j) =>
                  a && (
                    <p key={form.fields[j]?.id}>
                      {form.fields[j]?.text}
                      <strong>{a}</strong>
                      <small>Original · {rows[i]?.[j]}</small>
                    </p>
                  ),
              )}
            </details>
          ))}
        </>
      ) : (
        <>
          <p>
            Send {rows.length} {rows.length === 1 ? "response" : "responses"} to{" "}
            {selection ? `${selection.model} at ${selection.host}` : "Sarvam"} for analysis. Phone
            and email fields are excluded. Free text may contain personal details. Model charges may
            apply.
          </p>
          <button
            className="cta"
            type="button"
            disabled={busy}
            onClick={() =>
              run(async (signal) =>
                setResult(
                  await (
                    await demo("report", JSON.stringify({ form, rows, selection }), signal)
                  ).json(),
                ),
              )
            }
          >
            {busy ? "Analyzing…" : "Generate insights"}
          </button>
        </>
      )}
      {alert}
    </section>
  );
}
