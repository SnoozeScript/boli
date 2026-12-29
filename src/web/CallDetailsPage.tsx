// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  Languages,
  Pause,
  PhoneCall,
  PhoneOff,
  Play,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { arrayAnswer, automatic, choices, toForm } from "../builder";
import { type Call, type CallDetails, type Survey, surveyVersion, type Workspace } from "../shared";
import { CallLoader } from "./CallLoader";
import { CallTimeline, elapsed } from "./CallTimeline";
import { turnClip } from "./call-timing";
import { CallAgain, type CallRequest } from "./DirectCall";
import { useInterfaceLocale, useTranslation } from "./Language";
import { AnswerList, surveyAnswers } from "./Records";
import { reviewDraft, translatedDraft, unmatchedChoice } from "./review-choices";
import "./call-details.css";

export const historyCallId = (path: string) =>
  /^\/calls\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(path)?.[1];

export const callHref = (id: string) => `/responses/call/${id}`;
export const callStatus = (call: Pick<Call, "quality" | "confirmedAt">) =>
  call.confirmedAt
    ? "Confirmed"
    : call.quality === "review"
      ? "Needs review"
      : call.quality === "complete"
        ? "Complete response"
        : call.quality === "partial"
          ? "Partial response"
          : call.quality === "withdrawn"
            ? "Withdrawn"
            : call.quality === "declined"
              ? "Declined"
              : "No answers";
type Props = {
  id: string;
  surveys: Survey[];
  request: CallRequest;
  agent?: Workspace["liveAgent"];
  fromHistory?: boolean;
  onConfirmed: () => void;
};
export function CallViewer({ agent, id, surveys, request, onConfirmed, fromHistory }: Props) {
  const t = useTranslation();
  const locale = useInterfaceLocale();
  const [call, setCall] = useState<Call>();
  const [details, setDetails] = useState<CallDetails>();
  const [recording, setRecording] = useState<{ src: string; blob: Blob }>();
  const [audioMissing, setAudioMissing] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const clip = useRef<ReturnType<typeof turnClip>>(undefined);
  const transcript = useRef<HTMLOListElement>(null);
  const [starts, setStarts] = useState<number[]>([]);
  const [active, setActive] = useState(-1);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const el = audio.current;
    if (!recording || !el) return;
    const update = () => setPlaying(!el.paused);
    el.addEventListener("play", update);
    el.addEventListener("pause", update);
    return () => {
      el.removeEventListener("play", update);
      el.removeEventListener("pause", update);
    };
  }, [recording]);
  useEffect(() => {
    const list = transcript.current;
    const item = list?.querySelector<HTMLElement>(`[data-turn="${active}"]`);
    if (!item || !list?.offsetHeight) return;
    const bounds = item.getBoundingClientRect(),
      area = list.parentElement?.getBoundingClientRect();
    if (area && (bounds.top < area.top || bounds.bottom > area.bottom))
      item.scrollIntoView({
        block: "nearest",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  }, [active]);
  function jump(index: number) {
    const el = audio.current,
      selected = turnClip(starts, index);
    if (!el || !selected) return;
    if (index === active && !el.paused) {
      el.pause();
      return;
    }
    clip.current = selected;
    el.currentTime = selected.start;
    el.play().catch(() => setError("Could not play the recording."));
  }
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const [draft, edit] = useState<(string | null)[]>();
  const matching = useRef<AbortController | null>(null);
  const [matchingChoices, setMatching] = useState(false);
  useEffect(() => () => matching.current?.abort(), []);
  function beginReview() {
    if (!source || !details || !survey) return;
    const spoken = call?.spokenLanguage ?? details.language;
    const initial = reviewDraft(source, fields, details.answers, spoken);
    edit(initial);
    const controller = new AbortController();
    matching.current = controller;
    const translation = translatedDraft(survey, fields, initial, spoken, controller.signal);
    if (!translation) return;
    setMatching(true);
    void translation
      .then((next) => {
        if (!controller.signal.aborted)
          edit((current) =>
            current?.map((value, i) => (value === initial[i] ? (next[i] ?? value) : value)),
          );
      })
      .catch(() => {
        /* Manual choice selection remains available. */
      })
      .finally(() => {
        if (!controller.signal.aborted) setMatching(false);
      });
  }
  const [sending, send] = useState(false);
  const [issue, report] = useState("");
  const path = `calls/${id}`;
  const attemptTime = call?.attempts?.find((a) => a.id === id)?.at ?? call?.createdAt;
  const source = surveys.find((s) => s.id === call?.surveyId);
  const survey = surveyVersion(source, call?.surveyLanguage);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    setError("");
    async function read() {
      const next = await request<Call>(path, undefined, signal);
      if (signal.aborted) return;
      setCall(next);
      if (!next.mediaAvailable || !next.mediaSaved) {
        setDetails(undefined);
        setRecording(undefined);
        if (url) URL.revokeObjectURL(url);
        url = "";
      }
      if (
        (next.mediaAvailable && !next.mediaComplete) ||
        next.retryAt ||
        next.queued ||
        ["pending", "submitted"].includes(next.attempts?.at(-1)?.status ?? "") ||
        ["pending", "submitted"].includes(next.status)
      )
        timer = setTimeout(() => read().catch(fail), 15000);
      if (!next.mediaAvailable || !next.mediaSaved) return;
      const info = await request<CallDetails>(`${path}/media/details`, undefined, signal);
      if (signal.aborted) return;
      setDetails(info);
      if (url) return;
      const audio = await fetch(`/api/workspace/${path}/media/audio`, { signal });
      if (signal.aborted) return;
      if (audio.status === 404) {
        setAudioMissing(true);
        return;
      }
      if (!audio.ok || !audio.headers.get("content-type")?.startsWith("audio/"))
        throw Error("Recording unavailable.");
      const blob = await audio.blob();
      if (signal.aborted) return;
      url = URL.createObjectURL(blob);
      setAudioMissing(false);
      setRecording({ src: url, blob });
    }
    function fail(e: Error) {
      if (!signal.aborted) setError(e.message);
    }
    read().catch(fail);
    return () => {
      controller.abort();
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, request, revision]);
  async function confirm() {
    if (!call || !draft || sending) return;
    if (unmatched.length) {
      document.getElementById(`review-${unmatched[0]}`)?.focus();
      return;
    }
    send(true);
    report("");
    try {
      const result = await request<Pick<Call, "quality" | "answers" | "confirmedAt">>(
        `${path}/confirm`,
        { answers: draft },
      );
      setCall({ ...call, ...result });
      edit(undefined);
      onConfirmed();
    } catch (e) {
      report(e instanceof Error ? e.message : "Could not confirm this response.");
    } finally {
      send(false);
    }
  }
  const missed =
    fromHistory &&
    !!call?.attempts?.length &&
    !call.mediaAvailable &&
    (call.status === "busy" || call.status === "no_answer");
  const review = call?.quality === "review";
  const fields = !fromHistory && survey ? toForm(survey).fields : [];
  const unmatched = fields.flatMap((f, i) => (unmatchedChoice(f, draft?.[i]) ? [i] : []));
  const items =
    details?.messages.map((m) => ({
      name: [m.role === "user" ? "Caller" : "Agent", m.language_name]
        .filter((x) => x && x !== "unknown")
        .join(" · "),
      text: m.content,
      caller: m.role === "user",
      language:
        m.language_name && m.language_name.toLowerCase() !== "unknown" ? m.language_name : null,
    })) ?? [];
  const date = (value: string) =>
    new Date(value).toLocaleString(locale, { dateStyle: "medium", timeStyle: "medium" });
  const duration = call?.durationSeconds;
  const waitingForAnswers = review && call?.mediaAvailable && !details;
  const answers = review ? details?.answers : call?.answers;
  const rows = !fromHistory && survey && answers ? surveyAnswers(survey, answers) : [];
  const count = rows.filter((q) => !q.derived && q.value?.trim() && q.value.trim() !== "[]").length;
  const canConfirm =
    review && call?.status === "connected" && call.userSpeech !== false && !!details;
  return (
    <main className="call-view" data-history={fromHistory}>
      <header>
        <a href={fromHistory ? "/calls" : "/responses"}>
          <ArrowLeft />
          {t(fromHistory ? "Call history" : "Responses")}
        </a>
        {fromHistory ? (
          <a href={callHref(id)}>{t("View responses")}</a>
        ) : (
          source && !source.deletedAt && <a href={`/studio/${source.id}`}>{t("Open survey")}</a>
        )}
      </header>
      {error && (
        <div role="alert">
          {error}{" "}
          <button type="button" onClick={() => refresh((x) => x + 1)}>
            {t("Try again")}
          </button>
        </div>
      )}
      {!call && !error && <CallLoader />}
      {call && survey && (
        <>
          <div className="call-title">
            {fromHistory ? (
              <time dateTime={attemptTime}>{date(attemptTime ?? call.createdAt)}</time>
            ) : (
              <span className="call-tag" data-review={review} data-confirmed={!!call.confirmedAt}>
                {t(callStatus(call))}
              </span>
            )}
            <h2 dir="auto">{survey.title}</h2>
          </div>
          {fromHistory &&
            !!call.attempts?.length &&
            (call.attempts.length > 1 || call.status !== "connected") && (
              <div className="call-attempts" data-missed={missed}>
                <strong>
                  {call.attempts.length} {call.attempts.length === 1 ? "attempt" : "attempts"}
                </strong>
                {call.attempts.map((a, i) => (
                  <a
                    key={a.id}
                    href={`/calls/${a.id}`}
                    aria-current={a.id === call.id ? "page" : undefined}
                  >
                    <b>
                      {i + 1} · {t(a.status.replaceAll("_", " "))}
                    </b>
                    <time dateTime={a.at}>{date(a.at)}</time>
                  </a>
                ))}
                {call.retryAt ? (
                  <span className="retry-note">Next retry · {date(call.retryAt)}</span>
                ) : call.queued ? (
                  <span>Retry queued</span>
                ) : null}
                {call.canRetry && agent && !survey.deletedAt && (
                  <CallAgain
                    agent={agent}
                    call={call}
                    survey={survey}
                    request={request}
                    refresh={() => {
                      refresh((x) => x + 1);
                      onConfirmed();
                    }}
                  />
                )}
              </div>
            )}
          {!fromHistory && (
            <details className="call-overview">
              <summary>
                <span>
                  <ChevronDown aria-hidden="true" />
                  {t("Overview")}
                </span>
                <span>
                  {[
                    date(call.createdAt),
                    call.campaignId ? t("Campaign") : t("Direct call"),
                    t(call.status.replaceAll("_", " ")),
                    duration != null &&
                      `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, "0")}`,
                    t(call.spokenLanguage ?? details?.language ?? survey.language),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </summary>
              <dl>
                {Object.entries({
                  "Call ID": id,
                  "Call status": t(call.status.replaceAll("_", " ")),
                  Started:
                    call.campaignId && call.finishedAt === call.createdAt && duration
                      ? date(new Date(Date.parse(call.createdAt) - duration * 1000).toISOString())
                      : date(call.createdAt),
                  Finished: call.finishedAt && date(call.finishedAt),
                  "Survey language": survey.language,
                  "Spoken language": call.spokenLanguage ?? details?.language,
                  "Agent version": call.agentVersion,
                  "Campaign ID": call.campaignId,
                  Completion: call.completion,
                  Participation: call.participation,
                  "Ended by": details?.endedBy
                    ?.toLowerCase()
                    .replace("_ends", "")
                    .replace("user", "caller")
                    .replaceAll("_", " "),
                  "Conversation turns": details?.messages.length,
                  "Avg. agent reply":
                    details?.agentDelay != null ? `${details.agentDelay.toFixed(2)} s` : null,
                  "Avg. caller reply":
                    details?.callerDelay != null ? `${details.callerDelay.toFixed(2)} s` : null,
                  Confirmed: call.confirmedAt && date(call.confirmedAt),
                  "Last sync": call.reconciledAt && date(call.reconciledAt),
                  Reason: call.reason,
                }).map(
                  ([label, value]) =>
                    value != null && (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ),
                )}
              </dl>
              {call.campaignId && (
                <a href={`/responses/campaign/${call.campaignId}`}>
                  {t("View campaign responses")}
                </a>
              )}
            </details>
          )}
          {call.mediaError && (
            <p role="status">
              {call.mediaError} Boli will retry syncing the call details. This will not dial the
              number again.
            </p>
          )}
          <div className="call-columns" hidden={missed}>
            {!fromHistory && (
              <section className="call-answers" aria-label="Survey answers">
                <div className="call-tools">
                  <h3>Answers {!waitingForAnswers && <small>({count})</small>}</h3>
                  {canConfirm && !draft && (
                    <button type="button" onClick={beginReview}>
                      Review answers
                    </button>
                  )}
                </div>
                {review && !waitingForAnswers && (
                  <p>
                    Check the answers against the recording before confirming them for survey
                    results.
                  </p>
                )}
                {draft ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void confirm();
                    }}
                  >
                    {matchingChoices && <p role="status">Matching translated choices…</p>}
                    {!matchingChoices && unmatched.length > 0 && (
                      <p role="alert">
                        Choose a matching option for {unmatched.map((i) => `Q${i + 1}`).join(", ")}.
                        Use “No answer recorded” only if the caller skipped the question.
                      </p>
                    )}
                    {fields.map((f, i) => {
                      if (f.participation || automatic(f.kind) || f.kind === "note") return null;
                      const options = choices(f);
                      const value = draft[i] ?? "";
                      const change = (v: string) => {
                        report("");
                        edit(draft.with(i, v || null));
                      };
                      const original = details?.answers[i];
                      return (
                        <label key={f.id} htmlFor={`review-${i}`}>
                          Q{i + 1} · <bdi>{f.text}</bdi>
                          {original && (
                            <small>
                              Captured · <bdi>{original}</bdi>
                            </small>
                          )}
                          {options.length && !arrayAnswer(f.kind) && !f.other ? (
                            <select
                              id={`review-${i}`}
                              aria-invalid={unmatched.includes(i)}
                              value={value}
                              onChange={(e) => change(e.target.value)}
                            >
                              <option value="">No answer recorded</option>
                              {value && !options.includes(value) && (
                                <option disabled value={value}>
                                  Choose a matching option
                                </option>
                              )}
                              {options.map((o) => (
                                <option key={o} value={o}>
                                  {o}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <>
                              {arrayAnswer(f.kind) && (
                                <small>
                                  Use a JSON list in survey order. {options.join(" · ")}
                                </small>
                              )}
                              <textarea
                                id={`review-${i}`}
                                rows={2}
                                dir="auto"
                                maxLength={2000}
                                value={value}
                                onChange={(e) => change(e.target.value)}
                              />
                            </>
                          )}
                        </label>
                      );
                    })}
                    {issue && <p role="alert">{issue}</p>}
                    <div className="call-tools">
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => {
                          matching.current?.abort();
                          setMatching(false);
                          edit(undefined);
                          report("");
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        className="cta"
                        type="submit"
                        disabled={sending || unmatched.length > 0}
                      >
                        <Check />
                        {sending ? "Confirming…" : "Confirm response"}
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    {waitingForAnswers && !call.mediaSaved ? (
                      <p role="status">
                        Waiting for Sarvam call details. Answers will appear here for review after
                        the call is matched.
                      </p>
                    ) : waitingForAnswers ? (
                      !error && <CallLoader compact label={t("Loading responses…")} />
                    ) : (
                      <AnswerList questions={surveyAnswers(survey, answers ?? [])} />
                    )}

                    {call.confirmedAt && <p role="status">Confirmed · {date(call.confirmedAt)}</p>}
                    {review && call.userSpeech === false && (
                      <p>No speech recognized. Confirmation unavailable.</p>
                    )}
                  </>
                )}
              </section>
            )}
            <div className="call-conversation">
              <section className="call-transcript" aria-label="Transcript">
                {items.length > 0 ? (
                  <>
                    <div className="call-tools">
                      <h3>
                        Transcript <small>{items.length} turns</small>
                      </h3>
                      <a
                        aria-label="Download transcript"
                        download="transcript.txt"
                        href={`data:text/plain;charset=utf-8,${encodeURIComponent(items.map((m) => `${m.name}\n${m.text}`).join("\n\n"))}`}
                      >
                        <Download />
                        <span>Download transcript</span>
                      </a>
                    </div>
                    {starts.length > 0 && (
                      <small className="turn-hint">
                        Select a line to play that turn. Times are approximate.
                      </small>
                    )}
                    <div className="turn-event">
                      <PhoneCall />
                      Call started
                    </div>
                    <ol ref={transcript} aria-label="Call transcript">
                      {items.map((m, i) => {
                        const before = items
                          .slice(0, i)
                          .findLast((other) => !other.caller && other.language);
                        const changed =
                          !m.caller &&
                          m.language &&
                          before?.language &&
                          before.language !== m.language;
                        const start = starts[i];
                        return (
                          <li key={i} data-turn={i} data-caller={m.caller}>
                            {changed && (
                              <div className="turn-event language-change">
                                <Languages />
                                {before.language} → {m.language}
                              </div>
                            )}
                            <button
                              type="button"
                              disabled={start === undefined}
                              className="turn-jump"
                              aria-current={active === i}
                              onClick={() => jump(i)}
                              title={
                                start !== undefined
                                  ? `Play turn at approximately ${elapsed(start)}`
                                  : undefined
                              }
                            >
                              {start !== undefined &&
                                (active === i && playing ? <Pause /> : <Play />)}
                              <span>
                                <strong>
                                  {m.caller ? "Caller" : "Agent"}
                                  {start !== undefined && ` · ≈${elapsed(start)}`}
                                </strong>
                                <bdi>{m.text}</bdi>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                    <div className="turn-event">
                      <PhoneOff />
                      Call ended
                    </div>
                  </>
                ) : (
                  <div>
                    <h3>Transcript</h3>
                    {call.mediaAvailable && !details ? (
                      !error && <CallLoader compact label="Waiting for call details…" />
                    ) : (
                      <p>
                        {call.status === "no_answer"
                          ? "No one answered."
                          : call.status === "busy"
                            ? "The line was busy."
                            : "No transcript available."}
                      </p>
                    )}
                  </div>
                )}
              </section>
              {details && !recording && !error && (
                <div className="recording-status">
                  {audioMissing && call.mediaComplete ? (
                    "Recording unavailable."
                  ) : (
                    <CallLoader compact label={t("Preparing audio…")} />
                  )}
                </div>
              )}
              {recording && details && (
                <CallTimeline
                  audio={audio}
                  clip={clip}
                  recording={recording}
                  messages={details.messages}
                  onStarts={setStarts}
                  onActive={setActive}
                />
              )}
            </div>
          </div>
        </>
      )}
    </main>
  );
}
