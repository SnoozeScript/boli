import {
  AudioLines,
  Keyboard,
  Mic,
  PhoneCall,
  PhoneOff,
  RotateCcw,
  Send,
  Square,
  Undo2,
  Volume2,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  type Answer,
  automatic,
  device,
  displayAnswer,
  type Field,
  type Form,
} from "../../builder";
import { hasVoice, speechLocales } from "../../shared";
import { type TurnResult, turnOutput } from "../../voice-survey";
import { type Exchange, interpret, progress, questionText, replyHint } from "./conversation";
import { Insights } from "./SurveyTools";
import { canListen, demo, useMicrophone, usePlayback } from "./voice";
import "./conversation.css";

export type Rehearsal = {
  startedAt: number;
  id: string;
  cloud: boolean;
  history: Exchange[];
  result: "idle" | "saving" | "saved";
  error?: string;
};

type Props = {
  run?: Rehearsal;
  setRun: React.Dispatch<React.SetStateAction<Rehearsal | undefined>>;
  form: Form;
  sarvam: boolean;
  reason?: string;
  saveTest?: (id: string, answers: (Answer | null)[]) => Promise<void>;
  onStep: (id: string | undefined) => void;
};

function Timer({ start }: { start: number }) {
  const [time, setTime] = useState(() => Math.floor((Date.now() - start) / 1000));
  useEffect(() => {
    const timer = setInterval(() => setTime(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [start]);
  return (
    <time>
      {[Math.floor(time / 60), time % 60].map((v) => String(v).padStart(2, "0")).join(":")}
    </time>
  );
}

function Line({ caller, children }: { caller?: boolean; children: ReactNode }) {
  return (
    <div className={caller ? "caller-message" : "agent-message"}>
      <small>{caller ? "You" : "Boli"}</small>
      <p dir="auto">{children}</p>
    </div>
  );
}

export function Transcript({
  form,
  history,
  current,
  pending,
}: {
  form: Form;
  history: Exchange[];
  current?: Field;
  pending?: string;
}) {
  const log = useRef<HTMLDivElement>(null);
  const count = history.length + (pending ? 1 : 0);
  useEffect(() => {
    if (log.current && count) log.current.scrollTop = log.current.scrollHeight;
  }, [count]);
  const fields = new Map(form.fields.map((f) => [f.id, f]));
  return (
    <div
      className="agent-log"
      ref={log}
      role="log"
      aria-label="Conversation"
      lang={speechLocales[form.language]}
    >
      {history.map((item, i) => {
        const f = fields.get(item.id);
        if (!f) return null;
        return (
          <div key={item.key ?? item.id}>
            {history[i - 1]?.id !== item.id && <Line>{questionText(f, form.language)}</Line>}
            {item.text && <Line caller>{item.text}</Line>}
            {item.detected && item.detected !== form.language && (
              <small>Heard in {item.detected}</small>
            )}
            {item.reply && <Line>{item.reply}</Line>}
          </div>
        );
      })}
      {current && current.id !== history.at(-1)?.id && (
        <Line>{questionText(current, form.language)}</Line>
      )}
      {pending && <Line caller>{pending}</Line>}
    </div>
  );
}

function Conversation({
  form,
  sarvam,
  voice,
  setVoice,
  history,
  next,
  current,
  answers,
}: Pick<Props, "form" | "sarvam"> & {
  voice: boolean;
  setVoice: (enabled: boolean) => void;
  current?: Field;
  answers: Map<string, Answer>;
  history: Exchange[];
  next: (exchange: Exchange) => void;
}) {
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const language = form.language;
  const last = history.at(-1);
  const note = current?.kind === "note";
  const prompt = current ? questionText(current, language) : "";
  const announcement = [last?.reply, last?.answer === undefined && last ? "" : prompt]
    .filter(Boolean)
    .join(" ");
  function readNote() {
    if (current && note) next({ id: current.id, text: "", answer: "", reply: "" });
  }
  const mic = useMicrophone(language, sarvam, voice, (text, detected) => void send(text, detected));
  const playback = usePlayback(
    language,
    announcement.length <= 2400 ? announcement : prompt,
    sarvam,
    voice && !pending,
    () => {
      if (!current || document.hidden) return;
      if (note) readNote();
      else void mic.record();
    },
  );

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!voice && current && !note) input.current?.focus({ preventScroll: true });
  }, [voice, current, note]);

  function typeInstead() {
    mic.cancel();
    playback.player?.stop();
    setVoice(false);
  }

  async function send(text: string, detected?: Form["language"]) {
    const transcript = text.trim();
    if (!current || !transcript || active.current) return;
    mic.cancel();
    playback.player?.stop();
    const request = new AbortController();
    active.current = request;
    setDraft("");
    setPending(transcript);
    let turn: TurnResult | undefined;
    let failed = false;
    if (sarvam) {
      try {
        const response = await demo(
          "turn",
          JSON.stringify({ language, question: current, transcript, detected }),
          request.signal,
        );
        turn = turnOutput.parse(await response.json());
      } catch {
        failed = true;
      }
    }
    if (request.signal.aborted) return;
    const exchange = interpret(form, current, answers, transcript, turn, detected);
    if (
      language === "English" &&
      !exchange.reply &&
      !progress(form.fields, [...history, exchange]).current
    )
      exchange.reply = "Thanks, that’s everything.";
    next({ ...exchange, fallback: failed });
  }

  const listening = mic.status === "listening";
  const status = pending
    ? "Thinking…"
    : mic.status === "transcribing"
      ? "Transcribing…"
      : mic.status === "requesting"
        ? "Waiting for microphone…"
        : listening
          ? "Listening"
          : playback.state === "loading"
            ? "Preparing audio…"
            : playback.state === "playing"
              ? "Speaking"
              : current
                ? "Your turn"
                : "Demo complete";
  const hint = current && replyHint(current);
  return (
    <>
      <div className="agent-presence" data-speaking={listening || playback.state === "playing"}>
        <div
          className="agent-orb"
          aria-hidden="true"
          style={{ transform: `scale(${1 + mic.level * 0.2})` }}
        >
          <AudioLines />
        </div>
        <div>
          <strong role="status">{status}</strong>
          <small>
            {current ? `Question ${form.fields.findIndex((f) => f.id === current.id) + 1} · ` : ""}
            {language}
          </small>
        </div>
        {current && !pending && (
          <button
            type="button"
            className="plain"
            onClick={() => (voice ? typeInstead() : setVoice(true))}
          >
            {voice ? (
              <>
                <Keyboard />
                Text
              </>
            ) : (
              <>
                <Mic />
                Voice
              </>
            )}
          </button>
        )}
      </div>
      <Transcript form={form} history={history} current={current} pending={pending} />
      {last?.fallback && (
        <small className="agent-warning">
          Sarvam could not interpret this turn. Using local matching.
        </small>
      )}
      {voice && (mic.error || playback.error) && <p role="alert">{mic.error || playback.error}</p>}
      {current && (
        <>
          {hint && <small>{hint}</small>}
          {!note && (
            <form
              className="agent-composer"
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.trim()) void send(draft);
              }}
            >
              <input
                ref={input}
                value={draft}
                disabled={!!pending}
                aria-label="Reply to the agent"
                autoComplete="off"
                maxLength={2000}
                placeholder={listening ? "Type to switch to text" : "Type a reply…"}
                onChange={(e) => {
                  if (voice) typeInstead();
                  setDraft(e.target.value);
                }}
              />
              {voice && !pending ? (
                <button
                  type="button"
                  className="cta"
                  aria-label={listening ? "Send recording" : "Speak"}
                  disabled={
                    mic.status === "requesting" ||
                    mic.status === "transcribing" ||
                    playback.state === "loading" ||
                    !canListen(sarvam)
                  }
                  onClick={() => {
                    playback.player?.stop();
                    if (listening) mic.send();
                    else void mic.record();
                  }}
                >
                  {listening ? <Square /> : <Mic />}
                </button>
              ) : (
                <button
                  type="submit"
                  className="cta"
                  aria-label="Send reply"
                  disabled={!!pending || !draft.trim()}
                >
                  <Send />
                </button>
              )}
            </form>
          )}
          <div className="agent-controls">
            {voice && (
              <button
                type="button"
                className="plain"
                disabled={!playback.player || !!pending}
                onClick={() => {
                  mic.cancel();
                  if (playback.state === "playing") playback.player?.stop();
                  else playback.player?.play();
                }}
              >
                <Volume2 />
                {playback.state === "playing" ? "Stop audio" : "Replay"}
              </button>
            )}
            {note ? (
              <button type="button" onClick={readNote}>
                Continue
              </button>
            ) : (
              !current.required && (
                <button
                  type="button"
                  className="plain"
                  disabled={!!pending}
                  onClick={() => next({ id: current.id, text: "Skipped", reply: "", answer: "" })}
                >
                  Skip
                </button>
              )
            )}
          </div>
        </>
      )}
    </>
  );
}

function TestRun({ form, sarvam, reason, onStep, saveTest, run, setRun }: Props) {
  const [useCloud, setCloud] = useState(sarvam);
  const [voice, setVoice] = useState(false);
  const cloud = run?.cloud ?? useCloud;
  const history = run?.history ?? [];
  const result = run?.result;
  const saveError = run?.error;
  function update(patch: Partial<Rehearsal>) {
    setRun((prev) => (prev && prev.id === run?.id ? { ...prev, ...patch } : prev));
  }
  const { provided, answers, current } = progress(form.fields, history);
  const step = run ? current?.id : undefined;
  useEffect(() => {
    onStep(step);
    return () => onStep(undefined);
  }, [step, onStep]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) setVoice(false);
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  const reset = () => {
    setRun(undefined);
    setVoice(false);
  };
  const start = (speak: boolean) => {
    setRun({ id: crypto.randomUUID(), startedAt: Date.now(), cloud, history: [], result: "idle" });
    setVoice(speak);
  };
  const previous = history.findLastIndex((item) => item.answer !== undefined && item.text);
  const skipped = form.fields.filter((f) => !answers.has(f.id) && !automatic(f.kind)).length;
  return (
    <div className="agent-test conversation">
      {!run ? (
        <div className="intro-demo">
          <div className="agent-orb" aria-hidden="true">
            <AudioLines />
          </div>
          <h2>Talk to your agent</h2>
          <p>Try a conversation and follow the questions as your answers change the path.</p>
          <div className="test-settings">
            <div className="row">
              Language <b>{form.language}</b>
            </div>
            <div className="row">
              Questions{" "}
              <b>{form.fields.filter((f) => !automatic(f.kind) && f.kind !== "note").length}</b>
            </div>
            {sarvam && (
              <label className="voice-choice row">
                Use Sarvam
                <input
                  type="checkbox"
                  checked={cloud}
                  onChange={(e) => setCloud(e.target.checked)}
                />
              </label>
            )}
          </div>
          <button type="button" className="cta" disabled={!!reason} onClick={() => start(true)}>
            <PhoneCall /> Start voice test
          </button>
          <button
            type="button"
            className="text-test"
            disabled={!!reason}
            onClick={() => start(false)}
          >
            <Keyboard />
            Test with text
          </button>
          {reason && <p className="test-issue">{reason}</p>}
          <small>
            Voice mode opens your microphone after each question. Use sample data.{" "}
            {cloud
              ? `Sarvam processes replies and audio. Charges may apply.${hasVoice(form.language) ? "" : " Your browser reads the questions."}`
              : "Your browser may use an external speech service."}
          </small>
        </div>
      ) : (
        <>
          <div className="row agent-session">
            <strong>{cloud ? "Sarvam" : "Boli"} agent</strong>
            {current && <Timer start={run.startedAt} />}
            <button type="button" className="plain" disabled={result === "saving"} onClick={reset}>
              {current ? (
                <>
                  <PhoneOff /> End test
                </>
              ) : (
                <>
                  <RotateCcw /> Restart
                </>
              )}
            </button>
          </div>
          <Conversation
            key={history.length}
            form={form}
            current={current}
            answers={answers}
            sarvam={cloud}
            voice={voice}
            setVoice={setVoice}
            history={history}
            next={(item) =>
              update({ history: [...history, { ...item, key: crypto.randomUUID() }] })
            }
          />
          {previous >= 0 && result === "idle" && (
            <button
              className="plain previous-turn"
              type="button"
              onClick={() => {
                update({ error: undefined, history: history.slice(0, previous) });
              }}
            >
              <Undo2 />
              Previous question
            </button>
          )}
          {!current && (
            <div className="demo-result">
              <details>
                <summary>Review responses · {skipped} skipped by conditions</summary>
                <ol className="review">
                  {form.fields
                    .filter((f) => !automatic(f.kind))
                    .map((f) => {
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
              </details>
              {saveTest &&
                [...provided.values()].some((a) => a.length > 0) &&
                (result === "saved" ? (
                  <a className="view-all" href="#responses/tests">
                    View saved test runs
                  </a>
                ) : (
                  <button
                    type="button"
                    className="cta"
                    disabled={result === "saving"}
                    onClick={async () => {
                      update({ result: "saving", error: undefined });
                      try {
                        await saveTest(
                          run.id,
                          form.fields.map((f) => provided.get(f.id) ?? null),
                        );
                        update({ result: "saved" });
                      } catch (e) {
                        update({
                          result: "idle",
                          error: e instanceof Error ? e.message : "Unable to save the test.",
                        });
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
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function Agent(props: Props) {
  return <TestRun key={JSON.stringify(props.form)} {...props} />;
}
