// SPDX-License-Identifier: AGPL-3.0-or-later
import { ArrowLeft, ArrowUpRight, Check, Copy, Download, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { arrayAnswer, automatic, choices, toForm } from "../builder";
import { type Call, type CallDetails, type Survey, surveyVersion } from "../shared";
import type { CallRequest } from "./DirectCall";
import { useInterfaceLocale, useTranslation } from "./Language";
import { AnswerList, surveyAnswers } from "./Records";
import "./call-details.css";

export const callHref = (id: string) => `#responses/call/${id}`;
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
  onConfirmed: () => void;
  close?: () => void;
};
export function CallViewer(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, []);
  if (!props.close)
    return (
      <main className="workspace">
        <CallContent {...props} />
      </main>
    );
  return (
    <dialog className="call-drawer" ref={dialog} aria-label="Call details" onCancel={props.close}>
      <CallContent {...props} />
    </dialog>
  );
}

function CallContent({ id, surveys, request, onConfirmed, close }: Props) {
  const t = useTranslation();
  const locale = useInterfaceLocale();
  const [call, setCall] = useState<Call>();
  const [details, setDetails] = useState<CallDetails>();
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const [section, select] = useState("Transcript");
  const [copy, setCopy] = useState("Copy link");
  const [revision, refresh] = useState(0);
  const [draft, edit] = useState<(string | null)[]>();
  const [sending, send] = useState(false);
  const [issue, report] = useState("");
  const path = `calls/${id}`;
  const survey = surveyVersion(
    surveys.find((s) => s.id === call?.surveyId),
    call?.surveyLanguage,
  );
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
        setSrc("");
        if (url) URL.revokeObjectURL(url);
        if (!next.mediaAvailable) select("Overview");
      }
      if (
        (next.mediaAvailable && !next.mediaComplete) ||
        ["pending", "submitted"].includes(next.status)
      )
        timer = setTimeout(() => read().catch(fail), 15000);
      if (!next.mediaAvailable || !next.mediaSaved) return;
      const info = await request<CallDetails>(`${path}/media/details`, undefined, signal);
      if (signal.aborted) return;
      setDetails(info);
      if (url) return;
      const audio = await fetch(`/api/workspace/${path}/media/audio`, { signal });
      if (audio.status === 404) return;
      if (!audio.ok || !audio.headers.get("content-type")?.startsWith("audio/"))
        throw Error("Recording unavailable.");
      const blob = await audio.blob();
      if (signal.aborted) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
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
  const review = call?.quality === "review";
  const fields = survey ? toForm(survey).fields : [];
  const items =
    details?.messages.map((m) => ({
      name: [m.role === "user" ? "Caller" : "Agent", m.language_name]
        .filter((x) => x && x !== "unknown")
        .join(" · "),
      text: m.content,
      caller: m.role === "user",
    })) ?? [];
  const date = (value: string) =>
    new Date(value).toLocaleString(locale, { dateStyle: "medium", timeStyle: "medium" });
  const duration = call?.durationSeconds;
  const answers = review ? details?.answers : call?.answers;
  const rows = survey && answers ? surveyAnswers(survey, answers) : [];
  const count = rows.filter((q) => !q.derived && q.value?.trim() && q.value.trim() !== "[]").length;
  const canConfirm =
    review && call?.status === "connected" && call.userSpeech !== false && !!details;
  return (
    <article className="call-view">
      <header>
        {close ? (
          <a href={callHref(id)}>
            <ArrowUpRight />
            Open full page
          </a>
        ) : (
          <a href="#responses">
            <ArrowLeft />
            {t("Responses")}
          </a>
        )}
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(new URL(callHref(id), location.href).href);
              setCopy("Link copied");
            } catch {
              setCopy("Copy unavailable");
            }
          }}
        >
          <Copy />
          {copy}
        </button>
        {close && (
          <button type="button" aria-label="Close call details" onClick={close}>
            <X />
          </button>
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
      {!call && !error && <div role="status">Loading call…</div>}
      {call && survey && (
        <>
          <div className="call-title">
            <span className="call-tag" data-review={review}>
              {t(callStatus(call))}
            </span>
            <h2 dir="auto">{survey.title}</h2>
            <div>
              {[
                date(call.createdAt),
                call.campaignId ? t("Campaign") : t("Direct call"),
                t(call.status.replaceAll("_", " ")),
                duration != null &&
                  `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, "0")}`,
                t(call.spokenLanguage ?? survey.language),
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
          {src && (
            <div className="call-play">
              {/* biome-ignore lint/a11y/useMediaCaption: Transcript is available in the adjacent tab. */}
              <audio controls src={src} aria-label="Call recording" />
              <a download="call.wav" href={src} aria-label="Download audio" title="Download audio">
                <Download />
              </a>
            </div>
          )}
          {call.mediaError && <p role="status">{call.mediaError} Automatic retry scheduled.</p>}
          <nav aria-label="Call details">
            {["Transcript", "Overview", "Answers"].map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={section === name}
                onClick={() => select(name)}
              >
                {name}
                {name === "Answers" && count > 0 && ` (${count})`}
              </button>
            ))}
          </nav>
          {review && section !== "Answers" && (
            <div className="review-note">
              Excluded from survey results until confirmed.{" "}
              <button type="button" onClick={() => select("Answers")}>
                Review answers
              </button>
            </div>
          )}
          <section hidden={section !== "Transcript"}>
            {items.length > 0 ? (
              <>
                <div className="call-tools">
                  <strong>{items.length} turns</strong>
                  <a
                    download="transcript.txt"
                    href={`data:text/plain;charset=utf-8,${encodeURIComponent(items.map((m) => `${m.name}\n${m.text}`).join("\n\n"))}`}
                  >
                    <Download />
                    Download transcript
                  </a>
                </div>
                <ol aria-label="Call transcript">
                  {items.map((m, i) => (
                    <li key={i} data-caller={m.caller}>
                      <strong>{m.name}</strong>
                      <div dir="auto">{m.text}</div>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p>
                {call.mediaAvailable && !details
                  ? "Waiting for call details…"
                  : "No transcript available."}
              </p>
            )}
          </section>
          <section hidden={section !== "Overview"}>
            <dl>
              {Object.entries({
                "Call ID": id,
                "Call status": t(call.status.replaceAll("_", " ")),
                Started: date(call.createdAt),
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
            {!survey.deletedAt && <a href={`#studio/${survey.id}`}>{t("Open survey")}</a>}
            {call.campaignId && (
              <a href={`#responses/campaign/${call.campaignId}`}>{t("View campaign responses")}</a>
            )}
          </section>
          <section hidden={section !== "Answers"}>
            {review && (
              <p>
                Check the captured answers against the recording. Confirmed answers will be included
                in survey results.
              </p>
            )}
            {draft ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void confirm();
                }}
              >
                {fields.map((f, i) => {
                  if (f.participation || automatic(f.kind) || f.kind === "note") return null;
                  const options = choices(f);
                  const value = draft[i] ?? "";
                  const change = (v: string) => edit(draft.with(i, v || null));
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
                            <small>Use a JSON list in survey order. {options.join(" · ")}</small>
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
                      edit(undefined);
                      report("");
                    }}
                  >
                    Cancel
                  </button>
                  <button className="cta" type="submit" disabled={sending}>
                    <Check />
                    {sending ? "Confirming…" : "Confirm response"}
                  </button>
                </div>
              </form>
            ) : (
              <>
                {count ? <AnswerList questions={rows} /> : <p>{t("No answers recorded.")}</p>}
                {canConfirm && (
                  <button
                    className="cta"
                    type="button"
                    onClick={() => edit(fields.map((_, i) => details?.answers[i] ?? null))}
                  >
                    Review and correct answers
                  </button>
                )}
                {call.confirmedAt && <p role="status">Confirmed · {date(call.confirmedAt)}</p>}
                {review && call.userSpeech === false && (
                  <p>No speech recognized. Confirmation unavailable.</p>
                )}
              </>
            )}
          </section>
        </>
      )}
    </article>
  );
}
