import { AudioLines, Mic, Play, RotateCcw, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  type Answer,
  answerError,
  arrayAnswer,
  automatic,
  choices,
  device,
  displayAnswer,
  type Field,
  type Form,
  requiredNow,
  walk,
} from "../../builder";
import { hasVoice, speechLocales } from "../../shared";
import { spokenLabels } from "./labels";
import { Responses } from "./Responses";
import { Insights } from "./SurveyTools";
import { useMicrophone, usePlayback } from "./voice";

function Turn({
  f,
  fields,
  answers,
  language,
  sarvam,
  next,
}: {
  f: Field;
  fields: Field[];
  answers: Map<string, Answer>;
  language: Form["language"];
  sarvam: boolean;
  next: (a: Answer) => void;
}) {
  const lang = speechLocales[language];
  const [answer, setAnswer] = useState<Answer>(arrayAnswer(f.kind) ? [] : (f.defaultValue ?? ""));
  const [message, setMessage] = useState("");
  const values = choices(f);
  const labels = spokenLabels(f, language);
  const prompt = [f.text, f.hint, ...(f.rows ?? []), ...labels].filter(Boolean).join(" · ");

  const mic = useMicrophone(language, sarvam, f, (text, turn) => {
    if (turn) {
      setMessage(
        turn.action === "skip"
          ? f.required
            ? "This question is required."
            : "Select Skip to move on."
          : "",
      );
      setAnswer(turn.answer ?? (arrayAnswer(f.kind) ? [] : (f.defaultValue ?? "")));
      return;
    }
    setMessage("");
    const said = text.replace(/[.।!?]$/, "").trim();
    if (!values.length) {
      setAnswer(f.kind === "text" || f.kind === "long" ? text : said);
      return;
    }
    const match = values.find(
      (value, i) =>
        value.toLowerCase() === said.toLowerCase() ||
        labels[i]?.toLowerCase() === said.toLowerCase(),
    );
    if (!match) {
      setMessage(`Heard “${text}”. Choose a listed answer to continue.`);
      return;
    }
    setAnswer((old) => (Array.isArray(old) ? [...new Set([...old, match])] : match));
  });
  const reply = mic.heard?.turn?.reply;
  const { state, error, player } = usePlayback(language, prompt, sarvam, mic.heard?.turn);
  const busy = mic.status !== "ready";
  const listening = mic.status === "listening";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        if (f.kind === "note") return next("");
        const error = answerError(f, answer, answers, fields);
        if (error) return setMessage(error);
        next(typeof answer === "string" ? answer.trim() : answer);
      }}
    >
      <div className="agent-line">
        <span>
          <AudioLines /> {sarvam && hasVoice(language) ? "Sarvam" : "Boli"} agent
          <button
            className="plain"
            type="button"
            disabled={!player || busy}
            onClick={() => (state === "playing" ? player?.stop() : player?.play())}
          >
            <Volume2 />
            {state === "loading" ? "Loading…" : state === "playing" ? "Stop audio" : "Replay"}
          </button>
        </span>
        {f.section && <small>{f.section}</small>}
        <p lang={lang}>{f.text}</p>
        {f.hint && <small lang={lang}>{f.hint}</small>}
      </div>
      {mic.heard && (
        <div aria-live="polite">
          <p className="voice-note">
            Heard{mic.heard.detected ? ` in ${mic.heard.detected}` : ""} · “{mic.heard.transcript}”
          </p>
          {reply && <p lang={lang}>{reply}</p>}
        </div>
      )}
      {error && <p className="voice-note">{error}</p>}
      <fieldset disabled={busy}>
        <Responses
          f={f}
          values={values}
          labels={labels}
          answer={answer}
          set={(value) => {
            setAnswer(value);
            setMessage("");
          }}
        />
      </fieldset>
      <div aria-live="polite">
        {listening && (
          <p className="voice-note">
            {sarvam ? "Listening for up to 25 seconds. Press Stop to transcribe." : "Listening…"}
          </p>
        )}
        {mic.status === "transcribing" && <p>Transcribing your answer…</p>}
        {mic.status === "requesting" && <p>Waiting for microphone permission…</p>}
        {(message || mic.error) && <p role="alert">{message || mic.error}</p>}
      </div>
      <div className="dialog-actions">
        {mic.supported && !device(f.kind) && f.kind !== "note" && (
          <button
            type="button"
            disabled={state === "loading" || (busy && !listening)}
            onClick={() => {
              setMessage("");
              player?.stop();
              void mic.record();
            }}
          >
            <Mic />
            {listening ? "Stop" : "Speak"}
          </button>
        )}
        {!f.required && f.kind !== "note" && (
          <button type="button" className="plain" onClick={() => next("")}>
            Skip
          </button>
        )}
        <button
          type="submit"
          className="cta"
          disabled={(!answer.length && f.kind !== "note") || busy}
        >
          Continue
        </button>
      </div>
    </form>
  );
}

export function Agent({
  form,
  sarvam,
  reason,
  onStep,
  saveTest,
}: {
  form: Form;
  sarvam: boolean;
  reason?: string;
  saveTest?: (id: string, answers: (Answer | null)[]) => Promise<void>;
  onStep: (id: string | undefined) => void;
}) {
  const [result, setResult] = useState<"idle" | "saving" | "saved">("idle");
  const [saveError, setSaveError] = useState("");
  const [runId, setRunId] = useState("");
  const [cloud, setCloud] = useState(sarvam);
  const [provided, setAnswers] = useState(new Map<string, Answer>());
  const version = JSON.stringify(form);
  const [snapshot, setSnapshot] = useState("");
  const started = snapshot === version;
  useEffect(() => {
    if (snapshot && !started) {
      setSnapshot("");
      setAnswers(new Map());
    }
  }, [started, snapshot]);
  const { current, answers } = started
    ? walk(form.fields, provided)
    : { current: undefined, answers: new Map<string, Answer>() };
  const skipped = form.fields.length - answers.size;
  const step = current?.id;
  useEffect(() => {
    onStep(step);
    return () => onStep(undefined);
  }, [step, onStep]);
  return (
    <div className="agent-test">
      {!started ? (
        <div className="intro-demo">
          <div className="wave" aria-hidden="true">
            {[5, 9, 14, 7, 20, 30, 16, 9, 25, 42, 29, 17, 8, 23, 34, 15, 9, 16, 7, 4].map(
              (height, i) => (
                <i key={String(i + 1)} style={{ height }} />
              ),
            )}
          </div>
          <h2>Test your survey</h2>
          <p>
            Talk to the agent or type your answers to check each path. Saved demos appear separately
            under Test runs.
          </p>
          <div className="test-settings">
            <div className="row">
              Language <b>{form.language}</b>
            </div>
            <div className="row">
              Questions <b>{form.fields.length}</b>
            </div>
            {sarvam && (
              <label className="voice-choice row">
                Use Sarvam speech
                <input
                  type="checkbox"
                  checked={cloud}
                  onChange={(e) => setCloud(e.target.checked)}
                />
              </label>
            )}
          </div>
          <button
            type="button"
            className="cta"
            disabled={!!reason}
            onClick={() => {
              setRunId(crypto.randomUUID());
              setResult("idle");
              setSaveError("");
              setSnapshot(version);
            }}
          >
            <Play />
            Start demo
          </button>
          {reason && <p className="test-issue">{reason}</p>}
          <small>
            {cloud
              ? hasVoice(form.language)
                ? "Sarvam reads questions and interprets recordings. Use sample data. Charges may apply."
                : "Your browser reads questions. Sarvam interprets recordings. Use sample data. Charges may apply."
              : "Use sample data. Your browser may use an external speech service."}
          </small>
        </div>
      ) : (
        <>
          {current && (
            <div className="test-progress">
              Question {form.fields.indexOf(current) + 1} · {form.language}
            </div>
          )}
          {current ? (
            <Turn
              key={current.id}
              f={{ ...current, required: requiredNow(current, answers, form.fields) }}
              fields={form.fields}
              answers={answers}
              language={form.language}
              sarvam={cloud}
              next={(a) => setAnswers(new Map(provided).set(current.id, a))}
            />
          ) : (
            <>
              <h3>Demo complete</h3>
              <p>
                {provided.size} asked · {skipped} skipped by conditions
              </p>
              <ol className="review">
                {form.fields.map((f) => {
                  const a = answers.get(f.id);
                  return (
                    <li key={f.id}>
                      {f.text}
                      <strong>
                        {a === undefined
                          ? "Not asked"
                          : f.kind === "note"
                            ? "Read"
                            : displayAnswer(f, a) || "No answer"}
                      </strong>
                    </li>
                  );
                })}
              </ol>
              {saveTest &&
                [...provided.values()].some((a) => a.length > 0) &&
                (result === "saved" ? (
                  <a className="view-all" href="#responses/tests">
                    View saved test runs
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={result === "saving"}
                    onClick={async () => {
                      setResult("saving");
                      setSaveError("");
                      try {
                        await saveTest(
                          runId,
                          form.fields.map((f) => provided.get(f.id) ?? null),
                        );
                        setResult("saved");
                      } catch (e) {
                        setResult("idle");
                        setSaveError(e instanceof Error ? e.message : "Unable to save the test.");
                      }
                    }}
                  >
                    {result === "saving" ? "Saving…" : "Save test response"}
                  </button>
                ))}
              {!saveTest && <p>Save the survey before starting a demo to keep test responses.</p>}
              {saveError && <p role="alert">{saveError}</p>}
              {cloud && (
                <Insights
                  form={form}
                  rows={[
                    form.fields.map((f) => {
                      const a = answers.get(f.id);
                      return a && !device(f.kind) && !automatic(f.kind)
                        ? displayAnswer(f, a) || null
                        : null;
                    }),
                  ]}
                />
              )}
            </>
          )}
          <div className="row demo-history">
            {!!provided.size && result === "idle" && (
              <button
                className="plain"
                type="button"
                onClick={() => setAnswers(new Map([...provided].slice(0, -1)))}
              >
                Previous question
              </button>
            )}
            <button
              type="button"
              className="plain"
              disabled={result === "saving"}
              onClick={() => {
                setSnapshot("");
                setAnswers(new Map());
              }}
            >
              <RotateCcw />
              Restart
            </button>
          </div>
        </>
      )}
    </div>
  );
}
