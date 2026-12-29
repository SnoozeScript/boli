// SPDX-License-Identifier: AGPL-3.0-or-later
import { AudioLines, CheckCheck, CircleAlert, Download, Headphones, UserRound } from "lucide-react";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Call, CallDetails, Survey } from "../shared";
import { CallPlayer, clock } from "./CallPlayer";
import { turnStarts } from "./call-timing";
import type { CallRequest } from "./DirectCall";
import { AnswerList, surveyAnswers } from "./Records";
import "./call-media.css";

type Props = {
  call: Pick<Call, "mediaComplete" | "mediaError" | "id" | "mediaSaved" | "quality">;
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
  return (
    <div className="call-media" ref={ref}>
      <div className="media-heading">
        <strong>
          <Headphones size={18} />
          Recording &amp; transcript
        </strong>
        <span>
          {state.mediaComplete && <CheckCheck />}
          {state.mediaComplete ? "Saved in Boli" : "Automatic sync"}
        </span>
      </div>
      {review && (
        <div className="media-review">
          <CircleAlert size={16} />
          Needs review · Excluded from survey totals
        </div>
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
  const [audio, setAudio] = useState<{ src: string; blob: Blob } | null>();
  const player = useRef<HTMLAudioElement>(null);
  const [activity, setActivity] = useState<boolean[][]>([]);
  const starts = useMemo(() => turnStarts(activity, details?.messages ?? []), [activity, details]);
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
          setAudio({ src: url, blob });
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
  const turns = details?.messages.map((m) => {
    const name = speaker(m.role);
    const language = m.language_name?.trim();
    const label = language && language.toLowerCase() !== "unknown" ? language : "";
    return { name, language: label, text: m.content };
  });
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
        <CallPlayer
          key={audio.src}
          audioRef={player}
          onActivity={setActivity}
          {...audio}
          onError={() => setFailed(true)}
        />
      )}
      {details && turns && (
        <>
          <div className="media-heading transcript-heading">
            <strong>
              Transcript{" "}
              <span>
                {turns.length} {turns.length === 1 ? "turn" : "turns"}
              </span>
            </strong>
            {turns.length > 0 && (
              <a
                href={
                  "data:text/plain;charset=utf-8," +
                  encodeURIComponent(
                    turns
                      .map((t) => `${[t.name, t.language].filter(Boolean).join(" · ")}\n${t.text}`)
                      .join("\n\n"),
                  )
                }
                download="transcript.txt"
              >
                <Download size={15} /> Download transcript
              </a>
            )}
          </div>
          <Transcript
            turns={turns}
            starts={starts}
            player={player}
            onError={() => setFailed(true)}
          />
          <div className="media-stats">
            {details.language && details.language.toLowerCase() !== "unknown" && (
              <span>{details.language}</span>
            )}
            {details.endedBy && (
              <span>
                Ended by{" "}
                {details.endedBy
                  .toLowerCase()
                  .replace("_ends", "")
                  .replace("user", "caller")
                  .replaceAll("_", " ")}
              </span>
            )}
            {details.agentDelay != null && (
              <span>Avg. agent reply {details.agentDelay.toFixed(1)}s</span>
            )}
            {details.callerDelay != null && (
              <span>Avg. caller reply {details.callerDelay.toFixed(1)}s</span>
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

function Transcript({
  turns,
  starts,
  player,
  onError,
}: {
  turns: { name: string; language: string; text: string }[];
  starts: number[];
  player: RefObject<HTMLAudioElement | null>;
  onError: () => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const [active, setActive] = useState(-1);
  useEffect(() => {
    const audio = player.current;
    if (!audio || !starts.length) return;
    const sync = () => {
      const time = audio.currentTime;
      setActive(
        audio.ended || (audio.paused && time === 0)
          ? -1
          : starts.findLastIndex((start) => start <= time + 0.001),
      );
    };
    const events = ["play", "timeupdate", "seeking", "seeked", "ended"];
    sync();
    for (const event of events) audio.addEventListener(event, sync);
    return () => {
      for (const event of events) audio.removeEventListener(event, sync);
    };
  }, [player, starts]);

  useEffect(() => {
    const panel = list.current;
    const row = panel?.children[active];
    if (!panel || !row) return;
    const bounds = panel.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    if (rect.top >= bounds.top && rect.bottom <= bounds.bottom) return;
    panel.scrollTo({
      top: panel.scrollTop + rect.top - bounds.top - Math.max(0, (bounds.height - rect.height) / 2),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [active]);

  function playFrom(start: number) {
    const audio = player.current;
    if (!audio) return;
    audio.currentTime = start;
    audio.play().catch((err) => {
      if (err.name !== "AbortError") onError();
    });
  }
  return (
    <>
      {starts.length > 0 && (
        <div className="turn-hint">Select a line to play from there. Times are approximate.</div>
      )}
      <ol ref={list} aria-label="Call transcript">
        {turns.map(({ name, language, text }, i) => {
          const start = starts[i];
          const contents = (
            <>
              <span className="speaker-icon" aria-hidden="true">
                {name === "Caller" ? <UserRound /> : <AudioLines />}
              </span>
              <span className="turn-body">
                <strong>{name}</strong>
                {language && <small>{language}</small>}
                <span dir="auto">{text}</span>
              </span>
              {start != null && (
                <span className="turn-time" dir="ltr">
                  {clock(start)}
                </span>
              )}
            </>
          );
          return (
            <li key={i} data-speaker={name}>
              {start == null ? (
                <div className="turn-line">{contents}</div>
              ) : (
                <button
                  type="button"
                  className="turn-line"
                  aria-current={active === i ? "time" : undefined}
                  onClick={() => playFrom(start)}
                >
                  {contents}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
