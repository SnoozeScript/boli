// SPDX-License-Identifier: AGPL-3.0-or-later
import { CalendarClock, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { Language, Survey } from "../shared";
import { type Campaign, CampaignStats, campaignPollDelay, campaignStatus } from "./CampaignStatus";
import type { CallRequest } from "./DirectCall";
import { useInterfaceLanguage, useInterfaceLocale, useTranslation } from "./Language";
import { SurveyFilter } from "./Records";
import "./scheduled-calls.css";

type Schedule = Campaign & { surveyId: string; surveyLanguage?: Language | null };

export function ScheduledCalls({
  request,
  surveys,
  live,
  scheduling,
}: {
  request: CallRequest;
  surveys: Map<string, Survey>;
  live: boolean;
  scheduling: boolean;
}) {
  const t = useTranslation();
  const locale = useInterfaceLocale();
  const english = useInterfaceLanguage() === "English";
  const [rows, setRows] = useState<Schedule[]>();
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [checking, setChecking] = useState("");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (scheduling || checking) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const items = await request<Schedule[]>("campaigns", undefined, signal);
        if (signal.aborted) return;
        setRows(items);
        setError("");
        // Read stored results only. The dispatch worker handles provider polling.
        const delay = items.reduce(
          (min, item) => Math.min(min, campaignPollDelay(item) ?? 60000),
          60000,
        );
        timer = setTimeout(load, delay);
      } catch {
        if (!signal.aborted) {
          setError("Could not refresh campaign status.");
          timer = setTimeout(load, 30000);
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    setLoading(true);
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [request, scheduling, checking, reload]);
  const [checkError, setCheckError] = useState("");
  const [requested, setRequested] = useState("");
  async function check(item: Schedule) {
    setRequested("");
    setChecking(item.id);
    setCheckError("");
    try {
      await request(`surveys/${item.surveyId}/campaigns`, { check: item.id });
      if (item.phase === "poll" && item.state === "queued") setRequested(item.id);
    } catch (e) {
      setCheckError(e instanceof Error ? e.message : "Could not refresh campaign status.");
    } finally {
      setChecking("");
    }
  }
  useEffect(() => {
    if (!requested) return;
    const timer = setTimeout(() => {
      setRequested("");
      setReload((n) => n + 1);
    }, 5000);
    return () => clearTimeout(timer);
  }, [requested]);
  const visible = rows?.filter((item) => !filter || item.surveyId === filter) ?? [];
  const date = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return (
    <section className="history schedules" aria-labelledby="scheduled-heading">
      <div className="row">
        <h2 id="scheduled-heading">
          <CalendarClock aria-hidden="true" />
          {english ? "Scheduled calls" : t("Call campaigns")}
          {rows && <small>{visible.length}</small>}
        </h2>
        <div className="call-filters">
          {surveys.size > 1 && (
            <SurveyFilter
              surveys={Array.from(surveys.values())}
              value={filter}
              onChange={(value) => {
                setFilter(value);
                setExpanded(false);
              }}
            />
          )}
          <button
            type="button"
            disabled={loading || !!checking}
            onClick={() => {
              setCheckError("");
              setReload((n) => n + 1);
            }}
          >
            <RefreshCw />
            {loading ? t("Refreshing…") : t("Refresh")}
          </button>
        </div>
      </div>
      {(error || checkError) && <p role="alert">{t(error || checkError)}</p>}
      {!rows && !error && <p role="status">{t("Loading…")}</p>}
      {rows && !visible.length && (
        <p className="schedule-empty">
          {filter
            ? t("No campaigns for this survey yet.")
            : english
              ? "No scheduled calls yet. Save a survey, then choose Schedule calls to plan a campaign."
              : t("No phone calls")}
        </p>
      )}
      {(expanded ? visible : visible.slice(0, 3)).map((item) => {
        const survey = surveys.get(item.surveyId);
        const status = campaignStatus(item);
        const warning =
          item.reason ||
          !!item.rejectedRecords ||
          /uncertain|blocked|rejected|review|unknown|failed/i.test(status);
        return (
          <article key={item.id} className="schedule-entry">
            <div>
              <div className="schedule-name">
                <strong dir="auto">{item.name}</strong>
                <span data-warning={!!warning}>{t(status)}</span>
              </div>
              <p>
                <bdi>{survey?.title ?? t("Survey")}</bdi>
                {item.surveyLanguage && <> · {t(item.surveyLanguage)}</>}
              </p>
              <time dateTime={item.start}>
                {date.formatRange(new Date(item.start), new Date(item.end))}
              </time>
              <CampaignStats campaign={item} />
              {warning && (
                <p className="schedule-warning">
                  {t(
                    item.reason ||
                      "Review this import in Sarvam before resubmitting. Accepted numbers may still receive a call.",
                  )}
                </p>
              )}
            </div>
            {live && survey && !survey.deletedAt && (
              <button
                type="button"
                disabled={!!checking || loading || requested === item.id}
                onClick={() => void check(item)}
              >
                <RefreshCw />
                {checking === item.id || requested === item.id
                  ? t("Refreshing…")
                  : t("Check status")}
              </button>
            )}
          </article>
        );
      })}
      {visible.length > 3 && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? t("Collapse") : english ? "View all" : t("Expand")} ({visible.length})
        </button>
      )}
    </section>
  );
}
