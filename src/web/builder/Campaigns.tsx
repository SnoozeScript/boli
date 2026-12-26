import { FileUp, PhoneOutgoing, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  callingWindow,
  importLimit,
  parseRecipients,
  windowError,
  windowMinutes,
  type Zone,
  zones,
} from "../../campaign-plan";
import type { Draft, Language } from "../../shared";
import { Participation } from "../Participation";
import { campaignResponsesHref } from "../ResponsesPage";
import { Dialog } from "./Dialog";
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
type Source = { text: string; file?: string };
const message = (e: unknown) =>
  e instanceof Error ? e.message : "Check campaign status in Sarvam.";

function scheduleLabel(start: Date, end: Date, timeZone: Zone) {
  const date = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });
  return `${date.formatRange(start, end)} ${zones[timeZone]}`;
}

export function CampaignStats({ campaign }: { campaign: Campaign }) {
  const { id, name, recipients, attempts, connected, responses } = campaign;
  const count = `${responses} ${responses === 1 ? "response" : "responses"}`;
  return (
    <p>
      {recipients} listed · {attempts} {attempts === 1 ? "call" : "calls"} reported · {connected}{" "}
      connected ·{" "}
      <a
        href={campaignResponsesHref(id)}
        className="campaign-responses"
        aria-label={`View ${count} for ${name}`}
      >
        {count}
      </a>
      {campaign.completed !== undefined && ` · ${campaign.completed} complete`}
      {campaign.partial !== undefined && ` · ${campaign.partial} partial`}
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
  language,
  survey,
  close,
  request,
}: {
  id: string;
  title: string;
  language: Language;
  survey?: Draft;
  close: () => void;
  request: <T>(path: string, body?: unknown) => Promise<T>;
}) {
  const path = `surveys/${id}/campaigns`;
  const details = `${path}?details=true`;
  const [key] = useState(() => crypto.randomUUID());
  const [data, setData] = useState<Details>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [consented, setConsented] = useState(false);
  const [participation, setParticipation] = useState<string>();
  const [submitted, setSubmitted] = useState(false);
  const [view, setView] = useState<"edit" | "review" | "history">("edit");
  const [source, setSource] = useState<Source>({ text: "" });
  const [fields, setFields] = useState({
    name: title.slice(0, 80),
    date: "",
    from: "",
    to: "",
    timezone: "Asia/Kolkata" as Zone,
  });
  const file = useRef<HTMLInputElement>(null);
  const list = useMemo(() => parseRecipients(source.text, !!source.file), [source]);
  const count = list.phones.length;
  const { start, end } = callingWindow(fields);
  const timing = fields.date && fields.from && fields.to && windowError(start, end, count);
  const disabled =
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
  }, [request, details]);

  async function loadFile(input: File) {
    setBusy(true);
    setError("");
    try {
      if (input.size > importLimit) throw new Error("Choose a list up to 256 KB.");
      const text = await input.text();
      if (!text.trim()) throw new Error("The selected file is empty.");
      setSource({ file: input.name, text });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  const refresh = useCallback(
    async (check?: string) => {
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
    if (!data?.agent.binding) return setError("Reopen Call campaigns to review the agent.");
    setBusy(true);
    setError("");
    try {
      await request(path, {
        ...fields,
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
    <Dialog title="Call campaigns" close={close} pending={busy && view === "review"}>
      <div className="campaign-panel">
        <div className="campaign-nav">
          {!submitted && (
            <button
              type="button"
              className="plain"
              disabled={busy}
              aria-pressed={view !== "history"}
              onClick={() => setView("edit")}
            >
              New campaign
            </button>
          )}
          <button
            type="button"
            className="plain"
            disabled={busy}
            aria-pressed={view === "history"}
            onClick={() => setView("history")}
          >
            History {data && `(${data.campaigns.length})`}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {view === "history" ? (
          <div className="campaign-history">
            {submitted && !error && (
              <p role="status">Campaign request saved. Check the import before the first call.</p>
            )}
            {error && (
              <button type="button" disabled={busy} onClick={() => refresh()}>
                Reload history
              </button>
            )}
            {data && !data.campaigns.length && !submitted && (
              <p>No campaigns for this survey yet.</p>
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
                    <RefreshCw /> Check status
                  </button>
                </div>
                <p>
                  {scheduleLabel(new Date(c.start), new Date(c.end), fields.timezone)}
                  {c.agentVersion && ` · Agent v${c.agentVersion}`}
                </p>
                <CampaignStats campaign={c} />
                <strong>{campaignStatus(c)}</strong>
                {c.reason ? (
                  <p role="alert">{c.reason}</p>
                ) : c.rejectedRecords ||
                  c.status.includes("rejected") ||
                  c.status.includes("failed") ||
                  c.status === "unknown" ||
                  c.state === "review" ||
                  c.state === "uncertain" ? (
                  <p role="alert">
                    Review this import in Sarvam before resubmitting. Accepted numbers may still
                    receive a call.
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
              <strong>{fields.name}</strong>
              <p>
                {title} · {language}
              </p>
              <p>
                <PhoneOutgoing /> {data.agent.phone} · Agent v{data.agent.version}
              </p>
              <p>{scheduleLabel(start, end, fields.timezone)}</p>
              <details>
                <summary>
                  {count} unique {count === 1 ? "recipient" : "recipients"}
                </summary>
                <pre>{list.phones.join("\n")}</pre>
              </details>
            </div>
            <p>
              Boli queues your request for Sarvam to dial during this window, up to one number per
              second with no retries. If Sarvam rejects some numbers, it can still call the rest.
              Manage scheduled calls in Sarvam.
            </p>
            {timing && <p role="alert">{timing}</p>}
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
              Everyone listed agreed to receive this survey call. I authorize the call charges.
            </label>
            <div className="dialog-actions">
              <button disabled={busy} type="button" onClick={() => setView("edit")}>
                Back
              </button>
              <button className="cta" type="submit" disabled={disabled || !consented}>
                {busy ? "Scheduling…" : "Schedule paid calls"}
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
              Campaign name
              <input
                value={fields.name}
                onChange={(e) => setFields({ ...fields, name: e.target.value })}
                required
                maxLength={80}
              />
            </label>
            <div className="row">
              <label>
                Date
                <input
                  type="date"
                  required
                  value={fields.date}
                  onChange={(e) => setFields({ ...fields, date: e.target.value })}
                />
              </label>
              <label>
                Time zone
                <select
                  value={fields.timezone}
                  onChange={(e) => setFields({ ...fields, timezone: e.target.value as Zone })}
                >
                  <option value="Asia/Kolkata">IST (UTC +5:30)</option>
                  <option value="UTC">UTC</option>
                </select>
              </label>
            </div>
            <div className="row">
              <label>
                Start
                <input
                  type="time"
                  required
                  value={fields.from}
                  onChange={(e) => setFields({ ...fields, from: e.target.value })}
                />
              </label>
              <label>
                End
                <input
                  type="time"
                  required
                  value={fields.to}
                  onChange={(e) => setFields({ ...fields, to: e.target.value })}
                />
              </label>
            </div>
            {timing ? (
              <p role="alert">{timing}</p>
            ) : (
              <small>Allow at least {windowMinutes(count)} minutes on the same day.</small>
            )}
            <div>
              <div className="row">
                <label htmlFor="campaign-numbers">Phone numbers</label>
                <input
                  hidden
                  type="file"
                  accept=".csv,.txt,.tsv"
                  ref={file}
                  onChange={(e) => {
                    const input = e.target.files?.[0];
                    e.target.value = "";
                    if (input) loadFile(input);
                  }}
                />
                <button
                  className="plain"
                  disabled={busy}
                  type="button"
                  onClick={() => file.current?.click()}
                >
                  <FileUp /> {source.text ? "Replace with CSV" : "Import CSV"}
                </button>
              </div>
              <textarea
                id="campaign-numbers"
                rows={4}
                disabled={busy}
                required
                placeholder="Paste one number per line or import a CSV with a phone column"
                value={source.text}
                onChange={(e) => setSource({ text: e.target.value, file: source.file })}
              />
              <small>Include the country code with +. Ten-digit Indian mobiles get +91.</small>
              {source.file && <small>{source.file} · Only phone numbers will be sent.</small>}
              {list.error && <p role="alert">{list.error}</p>}
              <p aria-live="polite">
                {count} / 1,000 unique
                {list.duplicates
                  ? ` · ${list.duplicates} duplicate${list.duplicates === 1 ? "" : "s"} removed`
                  : ""}
                {list.local ? ` · ${list.local} with +91 added` : ""}
              </p>
            </div>
            <div className="row">
              <small>
                {language} · {data?.agent.phone ?? "Loading caller…"}
              </small>
              <button className="cta" type="submit" disabled={disabled}>
                Review calls
              </button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
