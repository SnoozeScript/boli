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

import { ArrowUpRight, CalendarClock, PhoneOff, PhoneOutgoing, RefreshCw } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { phoneCompatible } from "../builder";
import { internationalNumber } from "../campaign-plan";
import { decimalDigits } from "../language";
import { defaultRetries, type RetrySettings } from "../retries";
import {
  type Call,
  type CallPause,
  hasCalling,
  type Language,
  type Survey,
  surveyLanguages,
  surveyVersion,
  type Workspace,
} from "../shared";
import { Dialog } from "./builder/Dialog";
import { CallLoader } from "./CallLoader";
import { Dropdown } from "./Dropdown";
import { surveyOptions, useInterfaceLanguage, useTranslation } from "./Language";
import { Participation } from "./Participation";
import { RetryOptions } from "./RetryOptions";

export type CallRequest = <T>(path: string, body?: unknown, signal?: AbortSignal) => Promise<T>;
type Props = {
  survey: Survey;
  canTranslate?: boolean;
  onSurvey?: (survey: Survey) => void;
  request: CallRequest;
  agent?: Workspace["liveAgent"];
  onUpdate?: (call: Call) => void;
  back?: () => void;
  retryOf?: string;
  initialPhone?: string;
  initialLanguage?: Language;
  initialMode?: CallLanguageMode;
  previewOnly?: boolean;
  callPause?: CallPause;
  close: () => void;
};

function recorded(survey: Survey | undefined, index: number, answer: string | null) {
  const kind = survey?.fields?.[index]?.kind;
  return (
    !survey?.fields?.[index]?.participation &&
    answer?.trim() &&
    kind !== "hidden" &&
    kind !== "calculate" &&
    kind !== "note"
  );
}

export function hasResponse(call: Call, survey?: Survey) {
  return (
    (!call.quality || ["partial", "complete"].includes(call.quality)) &&
    call.status === "connected" &&
    call.answers?.some((a, i) => recorded(survey, i, a))
  );
}

export function callBlockedReason(survey: Survey) {
  if (!surveyLanguages(survey).some(hasCalling))
    return "Translate the survey to a supported language before calling.";
  if (!phoneCompatible(survey.fields))
    return "Replace device inputs with questions that can be answered by phone.";
}

// A dialog owns one request ID. Even if the POST times out, only GETs may follow it.
export function prepareCall(survey: Survey, request: CallRequest, agent?: Workspace["liveAgent"]) {
  const blocked = callBlockedReason(survey);
  const id = crypto.randomUUID();
  let submitted = false;
  let reason = "";
  return {
    blocked,
    get reason() {
      return reason;
    },
    submit(
      phone: string,
      consent: boolean,
      participationFieldId?: string,
      options?: RetrySettings & { retryOf?: string },
    ) {
      if (blocked || submitted || !consent || !internationalNumber.test(phone)) return;
      submitted = true;
      return request<{ id: string }>(
        `surveys/${survey.id}/calls`,
        {
          id,
          mode: "phone",
          language: survey.language,
          phone,
          consent,
          ...options,
          ...(agent ? { agentBinding: agent.binding } : {}),
          ...(participationFieldId ? { participationFieldId } : {}),
        },
        AbortSignal.timeout(30_000),
      )
        .then((result) => (result.id === id ? "submitted" : "unknown"))
        .catch((error) => {
          if (error?.status === 401) return "signed_out";
          if (error?.status === 503 && error.message === "Phone calls are disabled")
            return "disabled";
          if ([400, 403, 404, 409, 429, 503].includes(error?.status)) {
            reason = error.message;
            return "rejected";
          }
          return "unknown";
        });
    },
    async check(signal: AbortSignal) {
      const c = await request<Call>(`calls/${id}`, undefined, signal);
      const call =
        c.id === id && c.surveyId === survey.id && c.mode === "phone" && !c.campaignId
          ? c
          : undefined;
      return { call };
    },
  };
}

const outcomes = new Map([
  ["busy", "The line was busy."],
  ["no_answer", "No one answered."],
  ["failed", "The call failed."],
  ["signed_out", "Sign in again to place a call."],
  ["disabled", "Phone calls are disabled for this account."],
  ["rejected", "Call request declined. Check the saved survey and phone number."],
]);
const finished = (status: string) => status === "connected" || outcomes.has(status);

export function evidence(call: Call, t = (text: string) => text) {
  const labels: Record<string, string> = {
    review: "Needs review",
    empty: "No answers",
    declined: "Declined",
    withdrawn: "Withdrawn",
    consent_only: "Consent only",
    partial: "Partial response",
    complete: "Complete response",
  };
  return [
    call.quality && t(labels[call.quality] ?? ""),
    call.userSpeech === false ? t("No speech recognized") : null,
    call.agentVersion && `${t("Agent v")}${call.agentVersion}`,
    call.durationSeconds != null ? `${call.durationSeconds}s` : null,
    call.reconciledAt ? t("Checked against Sarvam") : null,
    call.reason,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function CallResult({
  call,
  survey,
  status,
}: {
  call?: Call;
  survey: Survey;
  status: string;
}) {
  const t = useTranslation();

  const saved = call && hasResponse(call, survey);
  const message =
    status === "connected"
      ? saved
        ? "Connected · Answers saved"
        : "Connected · No answers recorded"
      : status === "unknown"
        ? "Call status is uncertain. Check Sarvam before dialing again."
        : (outcomes.get(status) ?? "Call submitted. Waiting for the result…");
  return (
    <>
      <p role="status" data-saved={!!saved}>
        {t(message)}
      </p>
      {call && evidence(call, t) && <small>{evidence(call, t)}</small>}
      {saved && (
        <dl>
          {call.answers?.map((answer, i) =>
            recorded(survey, i, answer) ? (
              <div key={String(i + 1)}>
                <dt>
                  Q{i + 1} · <bdi>{survey.questions[i]}</bdi>
                </dt>
                <dd dir="auto">
                  {answer && ["yesno", "acknowledge"].includes(survey.fields?.[i]?.kind ?? "")
                    ? t(answer)
                    : answer}
                </dd>
              </div>
            ) : null,
          )}
        </dl>
      )}
    </>
  );
}

// Sarvam needs a concrete opening language. The agent asks for a preference
// and follows the reply, so Auto never needs a new translation or provider code.
export type CallLanguageMode = "auto" | Language;

export function callPauseMessage(reason: CallPause) {
  if (reason === "managed") return "Your host manages this agent. Paid calls are off.";
  if (reason === "deployment")
    return "Your agent is connected. The host has turned off paid calls.";
  return "Your agent is connected. Paid calls are off.";
}

export function CallPreviewNotice({ callPause }: { callPause?: CallPause }) {
  const t = useTranslation();
  return (
    <aside className="call-notice">
      <PhoneOff size={17} aria-hidden="true" />
      <div>
        <b>
          {t(
            callPause ? callPauseMessage(callPause) : "Phone calls are disabled for this account.",
          )}
        </b>{" "}
        {t("You can review calls without dialing.")}
        <div className="call-notice-links">
          <a href="/voice" target="_blank" rel="noreferrer" className="return-link">
            {t(callPause ? "Voice Agents settings" : "Connect Sarvam Voice Agents")}{" "}
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <a href="/docs/voice" target="_blank" rel="noreferrer" className="return-link">
            {t("Setup guide")} <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>
      </div>
    </aside>
  );
}

export function CallLanguagePicker({
  mode,
  greeting,
  choices,
  disabled,
  onChange,
}: {
  mode: CallLanguageMode;
  greeting: Language;
  choices?: Language[];
  disabled: boolean;
  onChange: (value: CallLanguageMode) => void;
}) {
  const t = useTranslation();
  const options = surveyOptions(t).filter(
    ({ value }) => hasCalling(value) && (!choices || choices.includes(value)),
  );
  return (
    <>
      <label>
        {t("Starting language")}
        <Dropdown
          aria-label={t("Starting language")}
          value={mode}
          disabled={disabled}
          options={[{ value: "auto", label: t("Auto") }, ...options]}
          onValueChange={(value) => onChange(value as CallLanguageMode)}
        />
      </label>
      <small>
        {t("Greeting")} · {t(mode === "auto" ? greeting : mode)}
      </small>
    </>
  );
}

const BulkCalls = lazy(async () => ({ default: (await import("./builder/Campaigns")).Campaigns }));

export function CallModeSwitch({
  bulk,
  change,
  disabled,
}: {
  bulk: boolean;
  change: () => void;
  disabled: boolean;
}) {
  const t = useTranslation();
  const english = useInterfaceLanguage() === "English";
  return (
    <fieldset className="call-mode" aria-label={t("Calls")}>
      <button
        type="button"
        aria-pressed={!bulk}
        disabled={disabled}
        onClick={bulk ? change : undefined}
      >
        <PhoneOutgoing aria-hidden="true" />
        {english ? "Single call" : t("Direct call")}
      </button>
      <button
        type="button"
        aria-pressed={bulk}
        disabled={disabled}
        onClick={!bulk ? change : undefined}
      >
        <CalendarClock aria-hidden="true" />
        {english ? "Schedule bulk calls" : t("Schedule calls")}
      </button>
    </fieldset>
  );
}

export function DirectCall({
  canTranslate,
  onSurvey,
  survey: original,
  request,
  onUpdate,
  close,
  agent,
  back,
  retryOf,
  initialPhone = "",
  initialLanguage,
  initialMode = "auto",
  previewOnly = false,
  callPause,
}: Props) {
  const t = useTranslation();
  const [retries, setRetries] = useState(
    retryOf ? { ...defaultRetries, maxRetries: 0 } : defaultRetries,
  );
  const [bulk, setBulk] = useState<boolean>();
  const choices = surveyLanguages(original).filter(hasCalling);
  const greeting = initialLanguage ?? choices[0] ?? original.language;
  const [mode, setMode] = useState(initialMode);
  const language = mode === "auto" ? greeting : mode;
  const survey = surveyVersion(original, language) ?? original;
  const [attempt, setAttempt] = useState(() => prepareCall(survey, request, agent));
  const [phone, setPhone] = useState(initialPhone);
  const validPhone = internationalNumber.test(phone);
  const [field, setField] = useState<string>();
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState<string>();
  const [call, setCall] = useState<Call>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [poll, setPoll] = useState({ delay: 0, remaining: 60 });
  const status = call?.status ?? submitted;
  const complete = !!status && finished(status);

  useEffect(() => {
    if (!submitted || complete || !poll.remaining) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function check() {
      setChecking(true);
      try {
        const result = await attempt.check(AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
        if (signal.aborted) return;
        if (result.call) {
          setCall(result.call);
          onUpdate?.(result.call);
        }
        setError(result.call ? "" : "This call could not be verified.");
        if (result.call && finished(result.call.status)) return;
      } catch {
        if (!signal.aborted) setError("Couldn’t refresh the call. Check your connection.");
      } finally {
        if (!signal.aborted) setChecking(false);
      }
      if (!signal.aborted) setPoll({ delay: 5000, remaining: poll.remaining - 1 });
    }
    const timer = window.setTimeout(check, poll.delay);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [attempt, submitted, complete, poll, onUpdate]);

  async function submit() {
    if (previewOnly) return;
    const result = attempt.submit(
      phone,
      consent,
      field,
      agent ? { ...retries, retryOf } : undefined,
    );
    if (!result) return;
    setSending(true);
    setSubmitted(await result);
    setSending(false);
  }

  const singleDialog = (
    <Dialog
      guide={status ? undefined : "direct"}
      title={
        status
          ? t("Call status")
          : retryOf
            ? "Call again"
            : back || previewOnly
              ? t("Direct call")
              : t("Call")
      }
      close={close}
      pending={sending}
    >
      {!status && !retryOf && !back && !previewOnly && !attempt.blocked && (
        <CallModeSwitch
          bulk={false}
          disabled={sending}
          change={() => {
            setConsent(false);
            setBulk(true);
          }}
        />
      )}
      <div className="direct-call">
        <div className="call-survey">
          <b>{survey.title}</b>
          <small>
            {t(survey.language)} · {survey.questions.length}{" "}
            {survey.questions.length === 1 ? t("question") : t("questions")}
            {status && ` · ${t("to")} •••• ${phone.slice(-4)}`}
          </small>
        </div>
        {!status && !retryOf && !attempt.blocked && (
          <CallLanguagePicker
            greeting={greeting}
            mode={mode}
            choices={choices}
            disabled={sending || previewOnly}
            onChange={(value) => {
              const next = surveyVersion(original, value === "auto" ? greeting : value);
              if (!next) return;
              setMode(value);
              setAttempt(prepareCall(next, request, agent));
              setConsent(false);
              setField(undefined);
            }}
          />
        )}
        {attempt.blocked ? (
          <>
            <p>{t(attempt.blocked)}</p>
            <a className="return-link" href={`/studio/${survey.id}`}>
              {t("Open survey")}
            </a>
          </>
        ) : previewOnly ? (
          <>
            <bdi dir="ltr">{phone}</bdi>
            <CallPreviewNotice callPause={callPause} />
            <button type="button" onClick={back ?? close}>
              {t("Back")}
            </button>
          </>
        ) : status ? (
          <>
            <CallResult survey={survey} status={status} call={call} />
            {call?.retryAt && <small>Next retry · {new Date(call.retryAt).toLocaleString()}</small>}
            {attempt.reason && <p role="alert">{t(attempt.reason)}</p>}
            {error && <p role="alert">{t(error)}</p>}
            {!complete && (
              <small>
                {!poll.remaining
                  ? t("Automatic updates paused. Refresh to check again.")
                  : t("Checking every 5 seconds. Closing this window won’t end the call.")}
              </small>
            )}
            <div className="row">
              {call && hasResponse(call, survey) ? (
                <a className="return-link" href="/responses">
                  {t("View responses")}
                </a>
              ) : (
                <a className="return-link" href="/calls">
                  {t("Call history")}
                </a>
              )}
              {complete ? (
                <button type="button" onClick={close}>
                  {t("Done")}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={checking}
                  onClick={() => setPoll({ delay: 0, remaining: 60 })}
                >
                  <RefreshCw aria-hidden="true" />
                  {checking ? t("Refreshing…") : t("Refresh")}
                </button>
              )}
            </div>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <label>
              {t("Phone number")}
              <input
                name="phone"
                type="tel"
                autoComplete="off"
                placeholder="+91 98765 43210"
                required
                aria-describedby="phone-format"
                aria-invalid={phone.length > 0 && !validPhone}
                value={phone}
                disabled={sending}
                onChange={(event) => {
                  setPhone(decimalDigits(event.target.value).replace(/[\s()-]/g, ""));
                  setConsent(false);
                }}
              />
            </label>
            <small id="phone-format">
              {retryOf && "Re-enter the original number. This replaces any pending retry. "}
              {t("Include + and the country code, with 8–15 digits in total.")}
            </small>
            {agent && (
              <small>
                {t("Agent v")}
                {agent.version} {t("· From ••••")} {agent.phone.slice(-4)}
              </small>
            )}
            {agent?.turnTools && (
              <Participation
                survey={survey}
                value={field}
                onChange={(id) => {
                  setField(id);
                  setConsent(false);
                }}
              />
            )}
            {agent && (
              <RetryOptions
                value={retries}
                disabled={sending}
                change={(v) => {
                  setRetries(v);
                  setConsent(false);
                }}
              />
            )}
            <label className="call-consent">
              <input
                type="checkbox"
                required
                checked={consent}
                disabled={sending || !validPhone}
                onChange={(event) => setConsent(event.target.checked)}
              />
              {t("This person agreed to receive this survey call.")}
            </label>
            <p>{t("Sarvam will call this number now. Call charges apply.")}</p>
            {agent?.turnTools && (
              <small>{t("Language switches may incur Sarvam translation charges.")}</small>
            )}
            <div className="row">
              <button type="button" onClick={back ?? close} disabled={sending}>
                {back ? t("Back") : t("Cancel")}
              </button>
              <button type="submit" className="cta" disabled={sending || !consent}>
                <PhoneOutgoing aria-hidden="true" />
                {sending ? t("Submitting…") : t("Place paid call")}
              </button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
  return (
    <>
      {bulk !== undefined && (
        <Suspense
          fallback={
            <Dialog title={t("Schedule calls")} close={close}>
              <CallLoader />
            </Dialog>
          }
        >
          <BulkCalls
            id={original.id}
            title={original.title}
            survey={original}
            language={greeting}
            live
            request={request}
            canTranslate={canTranslate}
            onSurvey={onSurvey}
            close={close}
            bulkMode={{ active: bulk, onSingle: () => setBulk(false) }}
          />
        </Suspense>
      )}
      {!bulk && singleDialog}
    </>
  );
}

export function CallAgain({
  call,
  agent,
  request,
  survey,
  refresh,
}: {
  call: Call;
  agent: Workspace["liveAgent"];
  request: CallRequest;
  survey: Survey;
  refresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="call-again" type="button" onClick={() => setOpen(true)}>
        <PhoneOutgoing size={15} aria-hidden="true" />
        Call again
      </button>
      {open &&
        createPortal(
          <div className="dashboard" style={{ display: "contents" }}>
            <DirectCall
              retryOf={call.id}
              initialLanguage={call.surveyLanguage ?? undefined}
              agent={agent}
              survey={survey}
              request={request}
              close={() => {
                setOpen(false);
                refresh();
              }}
            />
          </div>,
          document.querySelector(".shell") ?? document.body,
        )}
    </>
  );
}
