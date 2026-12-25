import { useEffect, useRef, useState } from "react";
import { automatic, type Form, privateField } from "../../builder";
import { type Language, languages } from "../../shared";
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
  initialTarget,
  enabled,
  manual,
}: Props & {
  apply: (form: Form) => void;
  enabled: boolean;
  initialTarget?: Language;
  manual?: (language: Language) => void;
}) {
  const choices = languages.filter((l) => l !== form.language);
  const [target, setTarget] = useState<Language>(
    initialTarget ?? (form.language === "Hindi" ? "English" : "Hindi"),
  );
  const [result, setResult] = useState<Form>();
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
    <Dialog title="Translate survey" close={close}>
      <p>
        Sarvam will translate every question, choice, row, hint, section and message from{" "}
        {form.language}. Review the wording before applying it. Model charges may apply.
      </p>
      <label>
        Translate to
        <select
          aria-label="Translate to"
          disabled={busy}
          value={target}
          onChange={(e) => {
            setTarget(e.target.value as Language);
            setResult(undefined);
          }}
        >
          {choices.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </label>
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
                <strong>{spokenLabels(f, target).join(" · ")}</strong>
              </li>
            ))}
          </ol>
        </>
      )}
      {alert}
      <div className="dialog-actions">
        {manual && !result && (
          <button type="button" className="plain" disabled={busy} onClick={() => manual(target)}>
            Already written in {target}
          </button>
        )}
        {result ? (
          <button type="button" className="cta" onClick={() => apply(result)}>
            Apply translation
          </button>
        ) : (
          <button
            className="cta"
            type="button"
            disabled={busy}
            onClick={() =>
              run(async (signal) =>
                setResult(
                  await (await demo("translate", JSON.stringify({ form, target }), signal)).json(),
                ),
              )
            }
          >
            {busy ? "Translating…" : "Translate"}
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
        Bulbul v4 Pro. Includes all conditional questions. Download clips before closing. Model
        charges may apply.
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
export function Insights({ form, rows }: { form: Form; rows: Rows }) {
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
            Send {rows.length} {rows.length === 1 ? "response" : "responses"} to Sarvam for
            analysis. Phone and email fields are excluded. Free text may contain personal details.
            Model charges may apply.
          </p>
          <button
            className="cta"
            type="button"
            disabled={busy}
            onClick={() =>
              run(async (signal) =>
                setResult(
                  await (await demo("report", JSON.stringify({ form, rows }), signal)).json(),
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
