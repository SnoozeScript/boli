// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "./Language";
import { campaignResponsesHref } from "./ResponsesPage";
export type Campaign = {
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
