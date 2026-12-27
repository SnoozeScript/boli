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
import { callingWindow, windowError, windowMinutes, type Zone, zones } from "../../campaign-plan";
import { hasCalling, type Language, type Survey, surveyVersion } from "../../shared";
import { Dropdown } from "../Dropdown";
import { surveyOptions, useInterfaceLocale, useTranslation } from "../Language";
import { Participation } from "../Participation";
import { campaignResponsesHref } from "../ResponsesPage";
import { CampaignTranslation } from "./CampaignTranslation";
import { Dialog } from "./Dialog";
import { RecipientList } from "./RecipientList";
import { type RecipientSource, recipients } from "./recipient-import";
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
  id,
  title,
  language: initialLanguage,
  live,
  setup,
  survey: original,
  canTranslate = false,
  onSurvey,
  close,
  request,
}: {
  id: string;
  title: string;
  language: Language;
  live: boolean;
  setup?: () => void;
  survey?: Survey;
  canTranslate?: boolean;
  onSurvey?: (survey: Survey) => void;
  close: () => void;
  request: <T>(path: string, body?: unknown) => Promise<T>;
}) {
  const t = useTranslation();

  const uiLocale = useInterfaceLocale();
  const [language, setLanguage] = useState(initialLanguage);
  const survey = surveyVersion(original, language);
  const surveyId = !original || survey ? id : undefined;
  const path = surveyId && `surveys/${surveyId}/campaigns`;
  const details = path && `${path}?details=true`;
  const [key] = useState(() => crypto.randomUUID());
  const [data, setData] = useState<Details>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [consented, setConsented] = useState(false);
  const [participation, setParticipation] = useState<string>();
  const [submitted, setSubmitted] = useState(false);
  const [view, setView] = useState<"edit" | "review" | "history">("edit");
  const [source, setSource] = useState<RecipientSource>({ text: "" });
  const [fields, setFields] = useState({
    name: title.slice(0, 80),
    date: "",
    from: "",
    to: "",
    timezone: "Asia/Kolkata" as Zone,
  });
  const list = useMemo(() => recipients(source), [source]);
  const count = list.phones.length;
  const { start, end } = callingWindow(fields);
  const timing = fields.date && fields.from && fields.to && windowError(start, end, count);
  const timingLabel =
    timing &&
    (timing.startsWith("Allow at least ")
      ? `${t("Allow at least")} ${windowMinutes(count)} ${t("minutes on the same day for this list.")}`
      : t(timing));
  const disabled =
    !live ||
    !surveyId ||
    busy ||
    !data ||
    !fields.date ||
    !fields.from ||
    !fields.to ||
    !fields.name.trim() ||
    !count ||
    !!list.error ||
    !!timing;

  useEffect(() => {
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
  }, [live, request, details]);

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
    if (!path || !details) return;
    if (!data?.agent.binding) return setError("Reopen Call campaigns to review the agent.");
    setBusy(true);
    setError("");
    try {
      await request(path, {
        ...fields,
        language,
        phones: list.phones,
        id: key,
        consent: true,
        agentBinding: data.agent.binding,
        participationFieldId: data.agent.turnTools ? participation : undefined,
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

  return (
    <Dialog
      title={t("Call campaigns")}
      close={close}
      pending={busy && (view === "review" || !surveyId)}
    >
      <div className="campaign-panel">
        {live && (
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
        ) : view === "review" && data ? (
          <form
            className="schedule"
            onSubmit={(e) => {
              e.preventDefault();
              if (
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
                {fields.name} · {t(language)}
              </strong>
              {(survey?.title ?? title) !== fields.name && (
                <p dir="auto">{survey?.title ?? title}</p>
              )}
              <p>
                <PhoneOutgoing /> {data.agent.phone} {t("· Agent v")}
                {data.agent.version}
              </p>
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
            <p>
              {t(
                "Boli queues your request for Sarvam to dial during this window, up to one number per second with no retries. If Sarvam rejects some numbers, it can still call the rest. Manage scheduled calls in Sarvam.",
              )}
            </p>
            {data.agent.turnTools && (
              <small>{t("Language switches may incur Sarvam translation charges.")}</small>
            )}
            {timing && <p role="alert">{timingLabel}</p>}
            {data.agent.turnTools && survey && (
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
            <div className="dialog-actions">
              <button disabled={busy} type="button" onClick={() => setView("edit")}>
                {t("Back")}
              </button>
              <button className="cta" type="submit" disabled={disabled || !consented}>
                {busy ? t("Scheduling…") : t("Schedule paid calls")}
              </button>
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
              setView("review");
            }}
          >
            <label>
              {t("Campaign name")}
              <input
                value={fields.name}
                onChange={(e) => setFields({ ...fields, name: e.target.value })}
                required
                maxLength={80}
              />
            </label>
            <div className="campaign-language">
              <label>
                {t("Starting language")}
                <Dropdown
                  aria-label={t("Starting language")}
                  value={language}
                  disabled={busy || !original}
                  options={
                    original
                      ? surveyOptions(t).filter((option) => hasCalling(option.value))
                      : [{ value: language, label: t(language) }]
                  }
                  onValueChange={(next) => {
                    if (next === language) return;
                    setLanguage(next as Language);
                    setConsented(false);
                    setParticipation(undefined);
                    setError("");
                  }}
                />
              </label>
              <small>
                {t("Calls start in this language and can switch when the person replies.")}
              </small>
              {original && (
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
            <div className="row">
              <label>
                {t("Start")}
                <input
                  type="time"
                  required
                  value={fields.from}
                  onChange={(e) => setFields({ ...fields, from: e.target.value })}
                />
              </label>
              <label>
                {t("End")}
                <input
                  type="time"
                  required
                  value={fields.to}
                  onChange={(e) => setFields({ ...fields, to: e.target.value })}
                />
              </label>
            </div>
            {timing ? (
              <p role="alert">{timingLabel}</p>
            ) : (
              <small>
                {t("Allow at least")} {windowMinutes(count)} {t("minutes on the same day.")}
              </small>
            )}
            {!live && (
              <div className="campaign-setup">
                <strong>{t("Connect Sarvam Voice Agents")}</strong>
                <small>
                  {t(
                    "Only the designated calling account can schedule a campaign. The server needs a published agent version, an outbound number and a Voice Agents key.",
                  )}
                </small>
                {setup && (
                  <button type="button" onClick={setup}>
                    {t("Agent and number setup")}
                  </button>
                )}
              </div>
            )}
            <div className="row">
              <small>{live && surveyId && (data?.agent.phone ?? t("Loading caller…"))}</small>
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
