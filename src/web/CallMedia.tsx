// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from "react";
import type { Call, CallDetails, Survey } from "../shared";
import type { CallRequest } from "./DirectCall";
import { AnswerList, surveyAnswers } from "./Records";
import "./call-media.css";

type Props = {
  call: Pick<
    Call,
    | "mediaComplete"
    | "mediaError"
    | "id"
    | "mediaSaved"
    | "durationSeconds"
    | "quality"
    | "agentVersion"
  >;
  survey: Survey;
  request: CallRequest;
};

export function CallMedia({ call, survey, request }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [latest, setLatest] = useState<Call>();
  const state = latest ?? call;
  const path = `calls/${call.id}/media`;
  useEffect(() => {
    const row = ref.current?.closest("details");
    if (!row) return;
    const update = () => setOpen(row.open);
    update();
    row.addEventListener("toggle", update);
    return () => row.removeEventListener("toggle", update);
  }, []);
  useEffect(() => {
    if (!open || state.mediaComplete) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      request<Call>(`calls/${call.id}`, undefined, controller.signal)
        .then(setLatest)
        .catch(() => {});
    }, 15000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [open, state.mediaComplete, call.id, request]);
  const review = call.quality === "review";
  const seconds = call.durationSeconds;
  return (
    <div className="call-media" ref={ref}>
      <div className="media-heading">
        <strong>Recording &amp; transcript</strong>
        <span>
          {[
            state.mediaComplete ? "Saved in Boli" : "Automatic sync",
            call.agentVersion && `Agent v${call.agentVersion}`,
            seconds != null &&
              `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      {review && (
        <div className="media-review">Needs review · This call is excluded from survey totals.</div>
      )}
      {state.mediaError && (
        <div role="status">{state.mediaError} Boli will retry automatically.</div>
      )}
      {open && state.mediaSaved && (
        <Conversation
          key={String(state.mediaComplete)}
          path={path}
          survey={survey}
          request={request}
          review={review}
        />
      )}
      {!state.mediaSaved && !state.mediaError && (
        <div role="status">Waiting for Sarvam call details…</div>
      )}
    </div>
  );
}

const speaker = (role: string) => (role === "user" ? "Caller" : "Agent");
function Conversation({
  path,
  survey,
  request,
  review,
}: {
  path: string;
  survey: Survey;
  request: CallRequest;
  review: boolean;
}) {
  const [details, setDetails] = useState<CallDetails>();
  const [audio, setAudio] = useState<string | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    let url = "";
    const fail = () => {
      if (!signal.aborted) setFailed(true);
    };
    request<CallDetails>(`${path}/details`, undefined, signal)
      .then((data) => {
        if (!signal.aborted) setDetails(data);
      })
      .catch(fail);
    fetch(`/api/workspace/${path}/audio`, { signal })
      .then(async (response) => {
        if (response.status === 404) {
          if (!signal.aborted) setAudio(null);
          return;
        }
        if (!response.ok || !response.headers.get("content-type")?.startsWith("audio/"))
          return fail();
        const blob = await response.blob();
        if (!signal.aborted) {
          url = URL.createObjectURL(blob);
          setAudio(url);
        }
      })
      .catch(fail);
    return () => {
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, request]);
  const answers =
    review && details
      ? surveyAnswers(survey, details.answers).filter((q) => !q.derived && q.value)
      : [];
  const turns = details?.messages.map((m) => ({
    label: [speaker(m.role), m.language_name].filter(Boolean).join(" · "),
    text: m.content,
  }));
  return (
    <>
      {failed ? (
        <div role="alert">
          Some call details could not load. Close and reopen this response to retry.
        </div>
      ) : (
        (audio === undefined || !details) && <div role="status">Loading conversation…</div>
      )}
      {audio && (
        <>
          {/* biome-ignore lint/a11y/useMediaCaption: The full transcript follows the player. */}
          <audio controls aria-label="Call recording" src={audio} onError={() => setFailed(true)} />
        </>
      )}
      {details && turns && (
        <>
          <div className="media-heading">
            <strong>Transcript · {turns.length} turns</strong>
            <span>
              {[
                details.language,
                details.endedBy &&
                  `Ended by ${details.endedBy.toLowerCase().replace("_ends", "").replace("user", "caller").replaceAll("_", " ")}`,
                details.agentDelay != null && `Avg. agent reply ${details.agentDelay.toFixed(1)}s`,
                details.callerDelay != null &&
                  `Avg. caller reply ${details.callerDelay.toFixed(1)}s`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
          <ol aria-label="Call transcript">
            {turns.map(({ label, text }, i) => (
              <li key={i}>
                <strong>{label}</strong>
                <div dir="auto">{text}</div>
              </li>
            ))}
          </ol>
          <div className="media-heading">
            {audio && (
              <a href={audio} download="call.wav">
                Download audio
              </a>
            )}
            {turns.length > 0 && (
              <a
                href={
                  "data:text/plain;charset=utf-8," +
                  encodeURIComponent(turns.map((t) => `${t.label}\n${t.text}`).join("\n\n"))
                }
                download="transcript.txt"
              >
                Download transcript
              </a>
            )}
          </div>
          {answers.length > 0 && (
            <>
              <strong>Captured answers · Needs review</strong>
              <AnswerList questions={answers} />
            </>
          )}
        </>
      )}
    </>
  );
}
