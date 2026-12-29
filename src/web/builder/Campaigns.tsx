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

import { PhoneOutgoing, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  callingWindow,
  dialingEnd,
  windowError,
  windowMinutes,
  type Zone,
  zones,
} from "../../campaign-plan";
import { defaultRetries } from "../../retries";
import { type Call, type CallPause, type Language, type Survey, surveyVersion } from "../../shared";
import { CallLoader } from "../CallLoader";
import {
  type CallLanguageMode,
  CallLanguagePicker,
  CallModeSwitch,
  CallPreviewNotice,
  type CallRequest,
  DirectCall,
} from "../DirectCall";
import { Dropdown } from "../Dropdown";
import { useInterfaceLocale, useTranslation } from "../Language";
import { Participation } from "../Participation";
import { campaignResponsesHref } from "../ResponsesPage";
import { RetryOptions } from "../RetryOptions";
import { CampaignTranslation } from "./CampaignTranslation";
import { Dialog } from "./Dialog";
import { RecipientList } from "./RecipientList";
import { type RecipientSource, recipients } from "./recipient-import";
import "./builder.css";
import "./campaigns.css";

type Campaign = {
  id: string;
  name: string;
  recipients: number;
  start: string;
  end: string;
  status: string;
  attempts: number;
  connected: number;
  responses: number;
  completed?: number;
  partial?: number;
  state?: string | null;
  phase?: string | null;
  reason?: string | null;
  agentVersion?: number | null;
  importStatus?: string | null;
  rejectedRecords?: number | null;
};
type Details = {
  closeIST?: string;
  agent: { phone: string; version: number; binding: string; turnTools?: boolean };
  campaigns: Campaign[];
};
const message = (e: unknown) =>
  e instanceof Error ? e.message : "Check campaign status in Sarvam.";

function scheduleLabel(start: Date, end: Date, timeZone: Zone, locale: string) {
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });
  return `${date.formatRange(start, end)} ${zones[timeZone]}`;
}

export function CampaignStats({ campaign }: { campaign: Campaign }) {
  const t = useTranslation();

  const { id, name, recipients, attempts, connected, responses } = campaign;
  const count = `${responses} ${responses === 1 ? t("response") : t("responses")}`;
  return (
    <p>
      {recipients} {t("listed ·")} {attempts} {attempts === 1 ? t("call") : t("calls")}{" "}
      {t("reported ·")} {connected} {t("connected ·")}{" "}
      <a
        href={campaignResponsesHref(id)}
        className="campaign-responses"
        aria-label={`${t("View")} ${count} ${t("for")} ${name}`}
      >
        {count}
      </a>
      {campaign.completed !== undefined && ` · ${campaign.completed} ${t("complete")}`}
      {campaign.partial !== undefined && ` · ${campaign.partial} ${t("partial")}`}
    </p>
  );
}

export function campaignStatus({ state, phase, status }: Campaign) {
  if (state === "uncertain" || status === "unknown") return "Delivery uncertain";
  if (state === "blocked") return "Blocked";
  if (state === "rejected") return "Rejected";
  if (state === "review") return "Needs review";
  if (phase === "upload") return "Importing recipients";
  if (phase === "create" && state === "sending") return "Creating campaign";
  if (status === "queued" || status === "pending") return "Queued";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

// Active jobs are refreshed by the worker. Read stored results without
// scheduling an extra provider request on each automatic update.
export function campaignPollDelay(c: Campaign) {
  if (
    ["finished", "blocked", "rejected", "uncertain", "review"].includes(c.state ?? "") ||
    /^(unknown|cancelled|ended)/i.test(c.status)
  )
    return;
  const now = Date.now();
  if (new Date(c.end).getTime() < now) return;
  if (
    c.phase === "create" ||
    c.phase === "upload" ||
    c.importStatus === "processing" ||
    /^(pending|queued)$|Import processing/i.test(c.status)
  )
    return 5000;
  if (c.phase === "poll" || /^active/i.test(c.status))
    return new Date(c.start).getTime() > now ? 60_000 : 15_000;
}

export function Campaigns({
  bulkMode,
  id,
  title,
  language: initialLanguage,
  live,
  callPause,
  setup,
  practice,
  survey: original,
  canTranslate = false,
  onSurvey,
  onUpdate,
  close,
  request,
}: {
  bulkMode?: { active: boolean; onSingle: () => void };
  id: string;
  title: string;
  language: Language;
  live: boolean;
  callPause?: CallPause;
  setup?: () => void;
  practice?: () => void;
  survey?: Survey;
  canTranslate?: boolean;
  onSurvey?: (survey: Survey) => void;
  close: () => void;
  onUpdate?: (call: Call) => void;
  request: CallRequest;
}) {
  const t = useTranslation();

  const uiLocale = useInterfaceLocale();
  const [mode, setMode] = useState<CallLanguageMode>("auto");
  const language = mode === "auto" ? initialLanguage : mode;
  const survey = surveyVersion(original, language);
  const surveyId = !original || survey ? id : undefined;
  const path = surveyId && `surveys/${surveyId}/campaigns`;
  const details = path && `${path}?details=true`;
  const [key] = useState(() => crypto.randomUUID());
  const [data, setData] = useState<Details>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retries, setRetries] = useState(defaultRetries);
  const [consented, setConsented] = useState(false);
  const [participation, setParticipation] = useState<string>();
  const [submitted, setSubmitted] = useState(false);
  const [view, setView] = useState<"edit" | "review" | "history" | "direct">("edit");
  const [source, setSource] = useState<RecipientSource>({ text: "" });
  const [fields, setFields] = useState({
    name: title.slice(0, 80),
    date: "",
    from: "",
    timezone: "Asia/Kolkata" as Zone,
  });
  const list = useMemo(() => recipients(source), [source]);
  const count = list.phones.length;
  const [scheduled, setScheduled] = useState<boolean>();
  const single = !!original && count === 1 && !list.error;
  const direct = !bulkMode && single && !(scheduled ?? !!(fields.date || fields.from));
  const to = dialingEnd(fields.from, fields.timezone, count, data?.closeIST);
  const { start, end } = callingWindow({ ...fields, to });
  const timing = !direct && fields.date && fields.from && windowError(start, end, count);
  const timingLabel =
    timing &&
    (timing.startsWith("Allow at least ")
      ? `${t("Allow at least")} ${windowMinutes(count)} ${t("minutes on the same day for this list.")}`
      : t(timing));
  const agent = live ? data?.agent : undefined;
  const disabled =
    !surveyId ||
    busy ||
    (live && !agent?.binding) ||
    !count ||
    !!list.error ||
    (!direct && (!fields.date || !fields.from || !fields.name.trim() || !!timing));

  useEffect(() => {
    if (bulkMode?.active === false) {
      setData(undefined);
      setError("");
      return;
    }
    if (!live || !details) return;
    let active = true;
    request<Details>(details)
      .then((data) => {
        if (active) setData(data);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [bulkMode?.active, live, request, details]);

  const refresh = useCallback(
    async (check?: string) => {
      if (!path || !details) return;
      setBusy(true);
      setError("");
      try {
        if (check) await request(path, { check });
        setData(await request<Details>(details));
      } catch (e) {
        setError(message(e));
      } finally {
        setBusy(false);
      }
    },
    [request, path, details],
  );

  useEffect(() => {
    if (!data || view !== "history" || busy || error) return;
    const delay = Math.min(...data.campaigns.map((c) => campaignPollDelay(c) ?? Infinity));
    if (!Number.isFinite(delay)) return;
    const timer = setTimeout(() => refresh(), delay);
    return () => clearTimeout(timer);
  }, [data, busy, error, view, refresh]);

  async function submit() {
    if (!path || !details || !live || direct || !consented) return;
    if (!agent?.binding) return setError("Reopen Call campaigns to review the agent.");
    setBusy(true);
    setError("");
    try {
      await request(path, {
        ...fields,
        to,
        language,
        phones: list.phones,
        id: key,
        consent: true,
        ...retries,
        agentBinding: agent.binding,
        participationFieldId: agent.turnTools ? participation : undefined,
      });
      setSubmitted(true);
      setView("history");
      setSource({ text: "" });
      setData(await request<Details>(details));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  if (bulkMode?.active === false) return null;
  if (view === "direct" && original && single)
    return (
      <DirectCall
        survey={original}
        initialLanguage={initialLanguage}
        initialMode={mode}
        initialPhone={list.phones[0]}
        previewOnly={!agent?.binding}
        callPause={callPause}
        agent={agent}
        onUpdate={onUpdate}
        request={request}
        close={close}
        back={() => setView("edit")}
      />
    );

  const setupNotice = (
    <div className="campaign-setup">
      <CallPreviewNotice callPause={callPause} />
      {practice && (
        <button type="button" onClick={practice}>
          {t("Try the agent")}
        </button>
      )}
      {setup && !callPause && (
        <button type="button" onClick={setup}>
          {t("Agent and number setup")}
        </button>
      )}
    </div>
  );

  return (
    <Dialog
      title={bulkMode ? t("Call") : t("Call campaigns")}
      close={close}
      pending={busy && (view === "review" || !surveyId)}
    >
      {bulkMode && view === "edit" && (
        <CallModeSwitch bulk disabled={busy} change={bulkMode.onSingle} />
      )}
      <div className="campaign-panel">
        {live && !bulkMode && (
          <div className="campaign-nav">
            {!submitted && (
              <button
                type="button"
                className="plain"
                disabled={busy}
                aria-pressed={view !== "history"}
                onClick={() => setView("edit")}
              >
                {t("New campaign")}
              </button>
            )}
            <button
              type="button"
              className="plain"
              disabled={busy || !surveyId}
              aria-pressed={view === "history"}
              onClick={() => setView("history")}
            >
              {t("History")} {data && `(${data.campaigns.length})`}
            </button>
          </div>
        )}
        {error && <p role="alert">{t(error)}</p>}
        {view === "history" ? (
          <div className="campaign-history">
            {!data && !error && <CallLoader />}
            {submitted && !error && (
              <p role="status">
                {t("Campaign request saved. Check the import before the first call.")}
              </p>
            )}
            {error && (
              <button type="button" disabled={busy} onClick={() => refresh()}>
                {t("Reload history")}
              </button>
            )}
            {data && !data.campaigns.length && !submitted && (
              <p>{t("No campaigns for this survey yet.")}</p>
            )}
            {data?.campaigns.map((c) => (
              <div key={c.id} className="clip">
                <div className="row">
                  <strong>{c.name}</strong>
                  <button
                    type="button"
                    className="plain"
                    disabled={busy}
                    onClick={() => refresh(c.id)}
                  >
                    <RefreshCw /> {t("Check status")}
                  </button>
                </div>
                <p>
                  {scheduleLabel(new Date(c.start), new Date(c.end), fields.timezone, uiLocale)}
                  {c.agentVersion && ` ${t("· Agent v")}${c.agentVersion}`}
                </p>
                <CampaignStats campaign={c} />
                <strong>{t(campaignStatus(c))}</strong>
                {c.reason ? (
                  <p role="alert">{c.reason}</p>
                ) : c.rejectedRecords ||
                  c.status.includes("rejected") ||
                  c.status.includes("failed") ||
                  c.status === "unknown" ||
                  c.state === "review" ||
                  c.state === "uncertain" ? (
                  <p role="alert">
                    {t(
                      "Review this import in Sarvam before resubmitting. Accepted numbers may still receive a call.",
                    )}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : view === "review" ? (
          <form
            className="schedule"
            onSubmit={(e) => {
              e.preventDefault();
              if (
                !agent?.binding ||
                disabled ||
                submitted ||
                !consented ||
                !new FormData(e.currentTarget).has("consent")
              )
                return;
              const problem = windowError(start, end, count);
              if (problem) return setError(problem);
              submit();
            }}
          >
            <div className="campaign-summary">
              <strong>
                {fields.name} · {mode === "auto" && `${t("Auto")} · `}
                {t(language)}
              </strong>
              {(survey?.title ?? title) !== fields.name && (
                <p dir="auto">{survey?.title ?? title}</p>
              )}
              {agent && (
                <p>
                  <PhoneOutgoing /> {agent.phone} {t("· Agent v")}
                  {agent.version}
                </p>
              )}
              <p>{scheduleLabel(start, end, fields.timezone, uiLocale)}</p>
              {source.file && (
                <small>
                  <bdi>{source.file}</bdi>
                  {"sheets" in source &&
                    ` · ${source.sheets[source.sheet]?.name} · ${source.columns.find((c) => c.value === source.column)?.label}`}
                </small>
              )}
              <details>
                <summary>
                  {count} {t("unique")} {count === 1 ? t("recipient") : t("recipients")}
                </summary>
                <pre dir="ltr">{list.phones.join("\n")}</pre>
              </details>
            </div>
            {agent?.binding ? (
              <>
                <p>
                  {retries.maxRetries
                    ? `Up to ${count * (retries.maxRetries + 1)} paid attempts across ${count} recipients. Busy or unanswered numbers get up to ${retries.maxRetries} retries, at least ${retries.retryMinutes} minutes apart, after the initial dialing window and within calling hours.`
                    : t(
                        "Boli queues your request for Sarvam to dial during this window, up to one number per second with no retries. If Sarvam rejects some numbers, it can still call the rest. Manage scheduled calls in Sarvam.",
                      )}
                </p>
                {agent.turnTools && (
                  <small>{t("Language switches may incur Sarvam translation charges.")}</small>
                )}
                {timing && <p role="alert">{timingLabel}</p>}
                {agent.turnTools && survey && (
                  <Participation
                    survey={survey}
                    value={participation}
                    onChange={(id) => {
                      setParticipation(id);
                      setConsented(false);
                    }}
                  />
                )}
                <label className="campaign-consent">
                  <input
                    type="checkbox"
                    name="consent"
                    required
                    checked={consented}
                    onChange={(e) => setConsented(e.currentTarget.checked)}
                  />
                  {t(
                    "Everyone listed agreed to receive this survey call. I authorize the call charges.",
                  )}
                </label>
              </>
            ) : (
              setupNotice
            )}
            <div className="dialog-actions">
              <button disabled={busy} type="button" onClick={() => setView("edit")}>
                {t("Back")}
              </button>
              {agent?.binding && (
                <button className="cta" type="submit" disabled={disabled || !consented}>
                  {busy ? t("Scheduling…") : t("Schedule paid calls")}
                </button>
              )}
            </div>
          </form>
        ) : (
          <form
            className="schedule"
            onSubmit={(e) => {
              e.preventDefault();
              if (disabled) return;
              setError("");
              setConsented(false);
              setView(direct ? "direct" : "review");
            }}
          >
            {!live && setupNotice}
            <label>
              {t("Campaign name")}
              <input
                value={fields.name}
                onChange={(e) => setFields({ ...fields, name: e.target.value })}
                required={!direct}
                maxLength={80}
              />
            </label>
            <div className="campaign-language">
              <CallLanguagePicker
                mode={mode}
                greeting={initialLanguage}
                disabled={busy || !original}
                onChange={(next) => {
                  setMode(next);
                  setConsented(false);
                  setParticipation(undefined);
                  setError("");
                }}
              />
              {original && mode !== "auto" && (
                <CampaignTranslation
                  original={original}
                  target={language}
                  enabled={canTranslate}
                  busy={busy}
                  setBusy={setBusy}
                  request={request}
                  onSurvey={(saved) => {
                    onSurvey?.(saved);
                  }}
                />
              )}
            </div>
            <RecipientList
              source={source}
              change={setSource}
              list={list}
              busy={busy}
              setBusy={setBusy}
            />
            {single && !bulkMode && (
              <div className="campaign-nav">
                <button
                  type="button"
                  className="plain"
                  disabled={busy}
                  aria-pressed={direct}
                  onClick={() => setScheduled(false)}
                >
                  {t("Direct call")}
                </button>
                <button
                  type="button"
                  className="plain"
                  disabled={busy}
                  aria-pressed={!direct}
                  onClick={() => setScheduled(true)}
                >
                  {t("Schedule calls")}
                </button>
              </div>
            )}
            {!direct && (
              <>
                <div className="row">
                  <label>
                    {t("Date")}
                    <input
                      type="date"
                      required
                      value={fields.date}
                      onChange={(e) => setFields({ ...fields, date: e.target.value })}
                    />
                  </label>
                  <label>
                    {t("Start")}
                    <input
                      type="time"
                      required
                      value={fields.from}
                      onChange={(e) => setFields({ ...fields, from: e.target.value })}
                    />
                  </label>
                </div>
                <div className="row">
                  <label>
                    {t("Time zone")}
                    <Dropdown
                      value={fields.timezone}
                      onValueChange={(selectedValue) =>
                        setFields({ ...fields, timezone: selectedValue as Zone })
                      }
                      options={[
                        { value: "Asia/Kolkata", label: "IST (UTC +5:30)" },
                        { value: "UTC", label: "UTC" },
                      ]}
                    />
                  </label>
                </div>
                {timing ? (
                  <p role="alert">{timingLabel}</p>
                ) : fields.date && fields.from && count > 0 && !list.error ? (
                  <small aria-live="polite">
                    {uiLocale.startsWith("en") ? "Dialing window" : t("Schedule calls")} ·{" "}
                    {fields.from}–{to} {zones[fields.timezone]}
                  </small>
                ) : null}
              </>
            )}
            {live && !direct && (
              <RetryOptions
                value={retries}
                disabled={busy}
                change={(v) => {
                  setRetries(v);
                  setConsented(false);
                }}
              />
            )}
            <div className="row">
              {live && surveyId && !data && !error ? (
                <CallLoader compact label={t("Loading caller…")} />
              ) : (
                <small>{live && surveyId && data?.agent.phone}</small>
              )}
              <button className="cta" type="submit" disabled={disabled}>
                {t("Review calls")}
              </button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
