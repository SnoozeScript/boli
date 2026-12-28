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

import {
  AudioLines,
  Check,
  CircleAlert,
  Copy,
  Headphones,
  Keyboard,
  Languages,
  ListChecks,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  RotateCcw,
  Send,
  SkipForward,
  Square,
  Undo2,
  Volume2,
} from "lucide-react";
import { type CSSProperties, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import {
  type Answer,
  automatic,
  device,
  displayAnswer,
  type Field,
  type Form,
  toDraft,
} from "../../builder";
import { fixedOptions } from "../../language";
import { type RehearsalSettings, rehearsalBase } from "../../rehearsal";
import type { AnalysisModel } from "../../shared";
import { hasCalling, hasVoice, speechLocales } from "../../shared";
import { type TurnResult, turnOutput } from "../../voice-survey";
import { ActionButton } from "../ActionTip";
import { useInterfaceLocale, useSurveyTranslation, useTranslation } from "../Language";
import { Participation } from "../Participation";
import { agentPrompt, type Exchange, interpret, progress, replyHint } from "./conversation";
import { rehearse, type Session } from "./rehearsal-audio";
import { Insights } from "./SurveyTools";
import { canListen, demo, useMicrophone, usePlayback } from "./voice";
import "./conversation.css";
import "./rehearsal.css";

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
  interpretation?: AnalysisModel;
  report?: AnalysisModel;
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

type Phase = "idle" | "ready" | "listening" | "speaking" | "thinking" | "muted" | "complete";
const waveform = [3, 8, 16, 9, 25, 15, 6, 13, 18, 9, 3];

export function VoiceMark({ phase, level = 0 }: { phase: Phase; level?: number }) {
  const fill = useId();
  const amplitude = Math.max(0, Math.min(1, level));
  return (
    <svg
      className="voice-mark"
      viewBox="0 0 100 100"
      data-phase={phase}
      aria-hidden="true"
      style={{ "--voice-volume": 0.54 + amplitude * 0.96 } as CSSProperties}
    >
      <defs>
        <radialGradient id={fill} cx="28%" cy="10%" r="98%">
          <stop stopColor="#66b796" />
          <stop offset=".53" stopColor="#207b5c" />
          <stop offset="1" stopColor="#0d493b" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="47" fill="#f6fbf8" stroke="#e2eee8" />
      <circle
        className="voice-ring"
        cx="50"
        cy="50"
        r="42"
        fill="none"
        stroke="#78b79f"
        strokeWidth="1.4"
        strokeDasharray="1 4"
      />
      <circle cx="50" cy="50" r="36" fill={phase === "muted" ? "#747d86" : `url(#${fill})`} />
      <g fill="none" stroke="#fff" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 44 Q29 17 56 21 M79 56 Q71 83 44 79" opacity=".25" />
        {phase === "complete" ? (
          <path d="m35 50 10 10 20-21" strokeWidth="5" />
        ) : (
          waveform.map((height, i) => {
            const x = 25 + i * 5;
            const bar = phase === "muted" ? 2 : height;
            return (
              <line
                key={x}
                x1={x}
                x2={x}
                y1={50 - bar / 2}
                y2={50 + bar / 2}
                strokeWidth="3.25"
                style={{ animationDelay: `${-i * 87}ms` }}
              />
            );
          })
        )}
      </g>
    </svg>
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
  const t = useTranslation();

  const uiLocale = useInterfaceLocale();
  const log = useRef<HTMLDivElement>(null);
  const count = history.length + (pending ? 1 : 0);
  useEffect(() => {
    const container = log.current;
    if (container && count && container.lastElementChild)
      container.scrollTop = Math.min(
        container.scrollHeight - container.clientHeight,
        container.scrollHeight - container.lastElementChild.clientHeight,
      );
  }, [count]);
  const fields = new Map(form.fields.map((f) => [f.id, f]));
  const groups: { key: string; text: string; caller: boolean; detected?: string }[] = [];
  function line(key: string, text: string, caller = false, detected?: string) {
    if (!text) return;
    const last = groups.at(-1);
    if (!caller && last && !last.caller) last.text += `\n${text}`;
    else groups.push({ key, text, caller, detected });
  }
  for (const [i, item] of history.entries()) {
    const f = fields.get(item.id);
    if (!f) continue;
    line(`prompt-${item.key ?? i}`, agentPrompt(form.language, f, history[i - 1]));
    line(`you-${item.key ?? item.id}`, item.text, true, item.detected);
  }
  line("latest", agentPrompt(form.language, current, history.at(-1)));
  if (pending) line("pending", pending, true);
  return (
    <div
      className="agent-log"
      ref={log}
      role="log"
      aria-label={t("Conversation")}
      lang={speechLocales[form.language]}
    >
      {groups.map(({ key, text, caller, detected }) => (
        <div key={key} className={caller ? "caller-message" : "agent-message"}>
          <small lang={uiLocale}>
            {caller ? t("You") : "Boli"}
            {detected && detected !== form.language ? ` · ${t(detected)}` : ""}
          </small>
          <p dir="auto">{text}</p>
        </div>
      ))}
    </div>
  );
}

function Conversation({
  form,
  sarvam,
  interpretation,
  voice,
  audio,
  setVoice,
  muted,
  setMuted,
  history,
  next,
  previous,
  current,
  answers,
}: Pick<Props, "form" | "sarvam" | "interpretation"> & {
  voice: boolean;
  audio: React.RefObject<HTMLAudioElement | null>;
  setVoice: (enabled: boolean) => void;
  muted: boolean;
  setMuted: (enabled: boolean) => void;
  current?: Field;
  answers: Map<string, Answer>;
  history: Exchange[];
  next: (exchange: Exchange) => void;
  previous?: () => void;
}) {
  const t = useTranslation();

  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const language = form.language;
  const surveyText = useSurveyTranslation(language);
  const last = history.at(-1);
  const note = current?.kind === "note";
  const announcement = agentPrompt(language, current, last);
  function readNote() {
    if (current && note) next({ id: current.id, text: "", answer: "", reply: "" });
  }
  const canRecord = voice && !draft && !note && !muted && !pending && !!current;
  const mic = useMicrophone(
    language,
    sarvam,
    canRecord,
    (text, detected) => void send(text, detected),
  );
  const playback = usePlayback(
    language,
    announcement,
    sarvam,
    voice && !pending,
    () => {
      if (!current || document.hidden) return;
      if (note) readNote();
      else if (canRecord) void mic.record();
    },
    audio,
  );
  const resume = useRef(false);
  const resumeMicrophone = useEffectEvent(() => {
    if (canRecord && playback.state === "idle" && !document.hidden) void mic.record();
  });
  useEffect(() => {
    if (!muted && resume.current) {
      resume.current = false;
      resumeMicrophone();
    }
  }, [muted]);

  function toggleMute() {
    if (!muted) mic.cancel();
    resume.current = muted;
    setMuted(!muted);
  }

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!voice && current && !note) input.current?.focus({ preventScroll: true });
  }, [voice, current, note]);

  function typeInstead() {
    mic.cancel();
    playback.player?.stop();
    setVoice(false);
    setMuted(false);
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
    if (sarvam || interpretation) {
      try {
        const response = await demo(
          "turn",
          JSON.stringify({
            language,
            question: {
              ...current,
              spokenOptions: current.spokenOptions ?? fixedOptions(current.kind, language),
            },
            transcript,
            detected,
            selection: interpretation,
          }),
          request.signal,
        );
        turn = turnOutput.parse(await response.json());
      } catch {
        failed = true;
      }
    }
    if (request.signal.aborted) return;
    const exchange = interpret(form, current, answers, transcript, turn, detected, surveyText);
    next({ ...exchange, fallback: failed });
  }

  const listening = mic.status === "listening";
  function presence(): [Phase, string] {
    if (pending) return ["thinking", "Thinking…"];
    if (mic.status === "transcribing") return ["thinking", "Transcribing…"];
    if (mic.status === "requesting") return ["thinking", "Mic permission…"];
    if (listening) return ["listening", "Listening"];
    if (playback.state === "loading") return ["thinking", "Preparing audio…"];
    if (playback.state === "playing") return ["speaking", "Speaking"];
    if (!current) return ["complete", "Demo complete"];
    if (muted) return ["muted", "Mic muted"];
    return ["ready", note ? "Note" : "Your turn"];
  }
  const [phase, status] = presence();
  const hint = current && replyHint(current, surveyText);
  return (
    <>
      <div className="agent-presence">
        <VoiceMark phase={phase} level={mic.level} />
        <div>
          <strong role="status">{t(status)}</strong>
          <small>
            {current ? `Q${form.fields.findIndex((f) => f.id === current.id) + 1} · ` : ""}
            {t(language)}
          </small>
        </div>
        {current && (
          <div className="agent-switches">
            {voice && !note && (
              <ActionButton
                type="button"
                className="plain mute-control"
                data-muted={muted}
                disabled={!canListen(sarvam)}
                title={muted ? t("Unmute microphone") : t("Mute microphone")}
                aria-label={muted ? t("Unmute microphone") : t("Mute microphone")}
                onClick={toggleMute}
              >
                {muted ? <MicOff /> : <Mic />}
                <span>{muted ? t("Unmute") : t("Mute")}</span>
              </ActionButton>
            )}
            <ActionButton
              type="button"
              className="plain"
              disabled={!!pending}
              title={voice ? t("Switch to text") : t("Switch to voice")}
              onClick={() => {
                if (voice) return typeInstead();
                setMuted(!canListen(sarvam) || !!draft.trim());
                setVoice(true);
              }}
            >
              {voice ? (
                <>
                  <Keyboard />
                  {t("Text")}
                </>
              ) : (
                <>
                  <Mic />
                  {t("Voice")}
                </>
              )}
            </ActionButton>
          </div>
        )}
      </div>
      <Transcript form={form} history={history} current={current} pending={pending} />
      {last?.fallback && (
        <small className="agent-warning">
          {t("The model could not interpret this turn. Using local matching.")}
        </small>
      )}
      {voice && (mic.error || playback.error) && (
        <p role="alert">{t(mic.error || playback.error)}</p>
      )}
      {current && (
        <>
          {hint && (
            <small dir="auto" lang={speechLocales[language]}>
              {hint}
            </small>
          )}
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
                dir="auto"
                value={draft}
                disabled={!!pending}
                aria-label={t("Reply to the agent")}
                enterKeyHint="send"
                autoComplete="off"
                maxLength={2000}
                placeholder={t("Type a reply…")}
                onChange={(e) => {
                  if (voice && !muted && !draft) mic.cancel();
                  setDraft(e.target.value);
                }}
              />
              {voice && !draft && !pending && !muted ? (
                <ActionButton
                  type="button"
                  className="cta"
                  aria-label={listening ? t("Send recording") : t("Speak")}
                  title={listening ? t("Stop and send recording") : t("Speak")}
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
                </ActionButton>
              ) : (
                <ActionButton
                  type="submit"
                  className="cta"
                  aria-label={t("Send reply")}
                  disabled={!!pending || !draft.trim()}
                >
                  <Send />
                </ActionButton>
              )}
            </form>
          )}
          <div className="agent-controls">
            {previous && (
              <ActionButton
                type="button"
                className="plain"
                onClick={previous}
                disabled={!!pending}
                aria-label={t("Previous question")}
                title={t("Previous question")}
              >
                <Undo2 /> {t("Previous")}
                <span>{t("question")}</span>
              </ActionButton>
            )}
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
                {playback.state === "playing" ? t("Stop audio") : t("Replay")}
              </button>
            )}
            {note ? (
              <button type="button" onClick={readNote}>
                {t("Continue")}
              </button>
            ) : (
              !current.required && (
                <button
                  type="button"
                  className="plain"
                  disabled={!!pending}
                  onClick={() =>
                    next({ id: current.id, text: surveyText("Skipped"), reply: "", answer: "" })
                  }
                >
                  <SkipForward /> {t("Skip")}
                </button>
              )
            )}
          </div>
        </>
      )}
    </>
  );
}

function TestRun({
  form,
  sarvam,
  interpretation,
  report,
  reason,
  onStep,
  saveTest,
  run,
  setRun,
}: Props) {
  const t = useTranslation();

  const [useCloud, setCloud] = useState(sarvam || !!interpretation);
  const [voice, setVoice] = useState(false);
  // Keep one playback element across question remounts on mobile browsers.
  const audio = useRef<HTMLAudioElement | null>(null);
  const [muted, setMuted] = useState(false);
  const [permission, setPermission] = useState<PermissionState>("prompt");
  const cloud = run?.cloud ?? useCloud;
  const cloudSpeech = cloud && sarvam;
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
    if (run || !navigator.permissions?.query) return;
    let status: PermissionStatus | undefined;
    let active = true;
    const check = () => {
      if (status) setPermission(status.state);
    };
    navigator.permissions
      .query({ name: "microphone" })
      .then((value) => {
        if (!active) return;
        status = value;
        check();
        status.addEventListener("change", check);
      })
      .catch(() => {});
    return () => {
      active = false;
      status?.removeEventListener("change", check);
    };
  }, [run]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) {
        setVoice(false);
        setMuted(false);
      }
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  const reset = () => {
    setRun(undefined);
    setVoice(false);
    setMuted(false);
  };
  const start = (speak: boolean) => {
    setRun({ id: crypto.randomUUID(), startedAt: Date.now(), cloud, history: [], result: "idle" });
    setVoice(speak);
    setMuted(speak && textOnly);
  };
  const previous = history.findLastIndex((item) => item.answer !== undefined && item.text);
  const goBack =
    previous >= 0 && result === "idle"
      ? () => update({ error: undefined, history: history.slice(0, previous) })
      : undefined;
  const available = typeof window === "undefined" || canListen(cloudSpeech);
  const canPlay =
    typeof window === "undefined" ||
    (cloudSpeech && hasVoice(form.language)) ||
    !!window.speechSynthesis;
  const microphone = !available
    ? "Unavailable"
    : permission === "denied"
      ? "Blocked"
      : permission === "granted"
        ? "Allowed"
        : "Ask on start";
  const textOnly = !available || permission === "denied";
  const questions = form.fields.filter((f) => !automatic(f.kind) && f.kind !== "note").length;
  const answered = [...provided.values()].filter((a) => a.length > 0).length;
  return (
    <div
      className="agent-test conversation"
      data-state={!run ? "idle" : current ? "active" : "complete"}
    >
      {!run ? (
        <div className="intro-demo">
          <VoiceMark phase="idle" />
          <h2>{t("Talk to your agent")}</h2>
          <p>{t("Try the survey as a caller. Your answers decide which questions come next.")}</p>
          <div className="test-settings">
            <div>
              <Languages />
              {t("Language")} <b>{t(form.language)}</b>
            </div>
            <div>
              <ListChecks />
              {t("Questions")} <b>{questions}</b>
            </div>
            <div>
              {textOnly ? <MicOff /> : <Mic />}
              {t("Microphone")} <b>{t(microphone)}</b>
            </div>
            {sarvam || interpretation ? (
              <label>
                <AudioLines />
                {sarvam ? t("Sarvam speech") : t("AI interpretation")}
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={cloud}
                  checked={cloud}
                  onChange={(e) => setCloud(e.target.checked)}
                />
              </label>
            ) : (
              <div>
                <AudioLines />
                {t("Speech")} <b>{t("Browser")}</b>
              </div>
            )}
          </div>
          {reason && (
            <p className="test-issue">
              <CircleAlert />
              {t(reason)}
            </p>
          )}
          <button
            type="button"
            className="cta"
            disabled={!!reason || (textOnly && !canPlay)}
            onClick={() => start(true)}
          >
            <PhoneCall /> {t("Start voice test")}
          </button>
          <button
            type="button"
            className="text-test"
            disabled={!!reason}
            onClick={() => start(false)}
          >
            <Keyboard />
            {t("Test with text")}
          </button>
          <small>
            {textOnly
              ? t("Your microphone is unavailable. You can type replies.")
              : t("Voice mode uses your microphone after each question.")}{" "}
            {t("Use sample data.")}{" "}
            {cloud &&
              interpretation &&
              `${interpretation.model} ${t("at")} ${interpretation.host} ${t("receives replies. Charges may apply.")} `}
            {cloudSpeech ? (
              <>
                {interpretation
                  ? t("Sarvam processes audio. Charges may apply.")
                  : t("Sarvam processes replies and audio. Charges may apply.")}
                {!hasVoice(form.language) && (
                  <> {t("Browser playback depends on installed voices.")}</>
                )}
              </>
            ) : (
              t("Your browser may use an external speech service.")
            )}
          </small>
        </div>
      ) : (
        <>
          <div className="row agent-session">
            <strong>{t("Practice")}</strong>
            {current && <Timer start={run.startedAt} />}
            <button type="button" className="plain" disabled={result === "saving"} onClick={reset}>
              {current ? (
                <>
                  <PhoneOff /> {t("End test")}
                </>
              ) : (
                <>
                  <RotateCcw /> {t("Restart")}
                </>
              )}
            </button>
          </div>
          <Conversation
            key={history.length}
            form={form}
            current={current}
            answers={answers}
            sarvam={cloudSpeech}
            interpretation={cloud ? interpretation : undefined}
            voice={voice}
            audio={audio}
            setVoice={setVoice}
            muted={muted}
            setMuted={setMuted}
            history={history}
            previous={goBack}
            next={(item) =>
              update({ history: [...history, { ...item, key: crypto.randomUUID() }] })
            }
          />
          {!current && goBack && (
            <button className="plain previous-turn" type="button" onClick={goBack}>
              <Undo2 />
              {t("Previous question")}
            </button>
          )}
          {!current && (
            <div className="demo-result">
              <details>
                <summary>
                  {t("Review responses")}{" "}
                  <small>
                    {answered} {t("answered ·")} {questions - answered} {t("skipped")}
                  </small>
                </summary>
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
                              ? t("Not asked")
                              : f.kind === "note"
                                ? t("Read")
                                : (f.kind === "yesno" || f.kind === "acknowledge"
                                    ? t(displayAnswer(f, a))
                                    : displayAnswer(f, a)) || t("No answer")}
                          </strong>
                        </li>
                      );
                    })}
                </ol>
              </details>
              {saveTest &&
                answered > 0 &&
                (result === "saved" ? (
                  <a className="view-all" href="#responses/tests">
                    <Check /> {t("View saved test runs")}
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
                    {result === "saving" ? t("Saving…") : t("Save test response")}
                  </button>
                ))}
              {!saveTest && (
                <p>{t("Save the survey before starting a demo to keep test responses.")}</p>
              )}
              {saveError && <p role="alert">{saveError}</p>}
              {(cloudSpeech || report) && (
                <Insights
                  selection={report}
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

type Line = { id: number; text: string; user: boolean };

function ConsoleTest({
  form,
  settings,
  disabled,
  participation,
}: {
  form: Form;
  settings: RehearsalSettings;
  disabled: boolean;
  participation?: string;
}) {
  const t = useTranslation();

  const [choice, setChoice] = useState<string>();
  const [runId, setRunId] = useState("");
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  async function create() {
    setPending(true);
    setError("");
    setCopied(false);
    setRunId("");
    try {
      const response = await fetch(`${rehearsalBase}/console`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          form,
          version: settings.version,
          participationFieldId: participation ?? choice,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.runId) setError(result.error || "Could not create a test.");
      else setRunId(result.runId);
    } catch {
      setError("Could not create a test. Try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <details className="console-test">
      <summary>{t("Sarvam console test")}</summary>
      <small>
        {t("Enter this draft’s run ID as")} <code>boli_run_id</code>{" "}
        {t("in Sarvam Test chat. It expires in 20 minutes. No audio or phone call.")}
      </small>
      {!settings.turnTools && !pending && (
        <Participation
          survey={toDraft(form)}
          value={choice}
          onChange={(id) => {
            setChoice(id);
            setRunId("");
          }}
        />
      )}
      <button type="button" onClick={create} disabled={disabled || pending}>
        {pending ? t("Creating…") : runId ? t("Create another run ID") : t("Create run ID")}
      </button>
      {runId && (
        <>
          <input
            type="text"
            readOnly
            value={runId}
            aria-label={t("Sarvam test run ID")}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button
            type="button"
            aria-label={t("Copy Sarvam test run ID")}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(runId);
                setCopied(true);
                setError("");
              } catch {
                setError("Select the run ID and copy it manually.");
              }
            }}
          >
            <Copy />
            {copied ? t("Copied") : t("Copy run ID")}
          </button>
        </>
      )}
      {error && <p role="alert">{t(error)}</p>}
    </details>
  );
}

export function SarvamTest({
  form,
  settings,
  reason,
  practice,
}: Pick<Props, "form" | "reason"> & { settings: RehearsalSettings; practice: () => void }) {
  const t = useTranslation();

  const [phase, setPhase] = useState<Phase>("idle");
  const [startedAt, setStartedAt] = useState(0);
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [participation, setParticipation] = useState<string>();
  const session = useRef<Session | undefined>(undefined);

  const log = useRef<HTMLDivElement>(null);
  const current = lines.at(-1)?.id;
  useEffect(() => {
    if (log.current && current) log.current.scrollTop = log.current.scrollHeight;
  }, [current]);
  useEffect(
    () => () => {
      const client = session.current;
      session.current = undefined;
      client?.stop();
    },
    [],
  );

  function start() {
    if (session.current) return;
    setLines([]);
    setError("");
    setMuted(false);
    setPhase("ready");
    setStartedAt(Date.now());
    let id = 0;
    session.current = rehearse(
      { form, version: settings.version, participationFieldId: participation },
      (event) => {
        if (event.type === "state" && (event.state === "listening" || event.state === "speaking"))
          setPhase(event.state);
        if (event.type === "line" && event.text.trim()) {
          const item = { id: ++id, text: event.text, user: event.user };
          setLines((previous) => [...previous.slice(-149), item]);
        }
      },
      (message) => {
        if (!session.current) return;
        session.current = undefined;
        setPhase("complete");
        setError(message ?? "");
      },
    );
  }
  const blocked = reason || (!hasCalling(form.language) && "Choose a supported calling language.");
  const done = phase === "complete";
  if (phase === "idle")
    return (
      <div className="conversation" data-state="idle">
        <div className="intro-demo">
          <VoiceMark phase="idle" />
          <h2>{t("Rehearse with Sarvam")}</h2>
          <p>{t("Talk to the published agent in this tab. No phone number is dialed.")}</p>
          <div className="test-settings">
            <div>
              <Headphones />
              {t("Agent version")} <b>v{settings.version}</b>
            </div>
            <div>
              <Languages />
              {t("Starts in")} <b>{t(form.language)}</b>
            </div>
            <div>
              <ListChecks />
              {t("Question order")}{" "}
              <b>{settings.turnTools ? t("Boli rules") : t("Agent prompt")}</b>
            </div>
          </div>
          {settings.turnTools && (
            <Participation
              survey={toDraft(form)}
              value={participation}
              onChange={setParticipation}
            />
          )}
          {blocked && (
            <p className="test-issue">
              <CircleAlert />
              {t(blocked)}
            </p>
          )}
          <button type="button" className="cta" disabled={!!blocked} onClick={start}>
            <Mic /> {t("Start rehearsal")}
          </button>
          <small>
            {t(
              "Sarvam receives this draft and microphone audio. Charges may apply. Use sample answers. The session ends after five minutes or when you leave this panel.",
            )}
          </small>
          {settings.consoleTest && (
            <ConsoleTest
              key={participation}
              form={form}
              settings={settings}
              disabled={!!blocked}
              participation={participation}
            />
          )}
        </div>
      </div>
    );
  const connecting = phase === "ready";
  const speaking = phase === "speaking";
  return (
    <div className="conversation" data-state={done ? "complete" : "active"}>
      <div className="row agent-session">
        <strong>
          {t("Sarvam v")}
          {settings.version}
        </strong>
        {!done && <Timer start={startedAt} />}
        {!done && (
          <button type="button" className="plain" onClick={() => session.current?.stop()}>
            <Square /> {t("End rehearsal")}
          </button>
        )}
      </div>
      <div className="agent-presence">
        <VoiceMark phase={error || (!done && !speaking && muted) ? "muted" : phase} />
        <div>
          <strong role="status">
            {done
              ? t("Rehearsal ended")
              : connecting
                ? t("Connecting…")
                : speaking
                  ? t("Speaking")
                  : muted
                    ? t("Muted")
                    : t("Listening")}
          </strong>
          <small>
            {done
              ? t("No phone call placed")
              : connecting
                ? t("Allow microphone access")
                : muted
                  ? t("Microphone off")
                  : t("Speak freely or interrupt")}
          </small>
        </div>
        {!done && !connecting && (
          <div className="agent-switches">
            <ActionButton
              type="button"
              className="plain mute-control"
              data-muted={muted}
              aria-label={muted ? t("Unmute microphone") : t("Mute microphone")}
              onClick={() => {
                session.current?.mute(!muted);
                setMuted(!muted);
              }}
            >
              {muted ? <MicOff /> : <Mic />}
            </ActionButton>
          </div>
        )}
      </div>
      {error && <p role="alert">{t(error)}</p>}
      <div className="agent-log" role="log" aria-label={t("Rehearsal transcript")} ref={log}>
        {lines.map((line) => (
          <div key={line.id} className={line.user ? "caller-message" : "agent-message"}>
            <small>{line.user ? t("You") : "Boli"}</small>
            <p dir="auto">{line.text}</p>
          </div>
        ))}
      </div>
      {done ? (
        <div className="demo-result">
          <button type="button" className="cta" onClick={() => setPhase("idle")}>
            <RotateCcw /> {t("New rehearsal")}
          </button>
          <button type="button" onClick={practice}>
            {t("Back to practice")}
          </button>
        </div>
      ) : (
        <small>{t("Keep this panel open. Editing the survey ends the rehearsal.")}</small>
      )}
    </div>
  );
}

export function Agent(props: Props) {
  const t = useTranslation();

  const [settings, setSettings] = useState<RehearsalSettings>();
  const [managed, setManaged] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(rehearsalBase, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data?.version) setSettings(data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const key = JSON.stringify(props.form);
  const choose = settings && !props.run;
  return (
    <div className={choose ? "rehearsal-panel" : "rehearsal-practice"}>
      {choose && (
        <fieldset className="rehearsal-modes" aria-label={t("Test mode")}>
          <button type="button" aria-pressed={!managed} onClick={() => setManaged(false)}>
            {t("Practice")}
          </button>
          <button type="button" aria-pressed={managed} onClick={() => setManaged(true)}>
            {t("Sarvam agent")}
          </button>
        </fieldset>
      )}
      {choose && managed ? (
        <SarvamTest
          key={key}
          form={props.form}
          reason={props.reason}
          settings={settings}
          practice={() => setManaged(false)}
        />
      ) : (
        <TestRun key={key} {...props} />
      )}
    </div>
  );
}
