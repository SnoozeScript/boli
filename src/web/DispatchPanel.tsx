import "./dispatch.css";
import { ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { internationalNumber } from "../campaign-plan";
import type { Workspace } from "../shared";
import type { CallRequest } from "./DirectCall";

type DispatchHealth = {
  pending: number;
  uncertain: number;
  suppressed: number;
  callingHours: string;
  dayLimit: number;
  cohortLimit: number;
  reason?: string;
  syncError?: string;
  lastSync?: string;
};
export function DispatchPanel({
  agent,
  request,
}: {
  agent: NonNullable<Workspace["liveAgent"]>;
  request: CallRequest;
}) {
  const [health, setHealth] = useState<DispatchHealth>();
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const check = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const data = await request<DispatchHealth>("dispatch", undefined, signal);
        if (!signal?.aborted) {
          setHealth(data);
          setFailed(false);
        }
      } catch {
        if (!signal?.aborted) setFailed(true);
      }
    },
    [request],
  );
  useEffect(() => {
    const controller = new AbortController();
    void check(controller.signal);
    const timer = setInterval(() => void check(controller.signal), 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [check]);
  async function block() {
    if (saving || !internationalNumber.test(phone)) return;
    setSaving(true);
    try {
      const { reviewCampaigns } = await request<{ reviewCampaigns: number }>("dispatch/suppress", {
        phone,
      });
      setPhone("");
      setNotice(
        reviewCampaigns
          ? `Blocked in Boli. Check ${reviewCampaigns} uploaded campaign(s) in Sarvam before the next dial.`
          : "Blocked for future Boli calls.",
      );
      await check();
    } catch {
      setNotice("Couldn’t confirm the block. Check the number and try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="dispatch-panel" aria-label="Outbound controls">
      <div>
        <ShieldCheck aria-hidden="true" size={16} />
        <b>Outbound only</b>
        <span>
          Agent v{agent.version} · •••• {agent.phone.slice(-4)}
        </span>
      </div>
      {health && (
        <>
          <p>
            {health.callingHours} · {health.pending} pending · {health.uncertain} to review ·{" "}
            {health.suppressed} blocked
          </p>
          {health.reason && <p role="alert">{health.reason}</p>}
          {health.syncError && (
            <p role="status">Result sync delayed. Sarvam will be checked again automatically.</p>
          )}
        </>
      )}
      {failed && <p role="alert">Couldn’t verify outbound status.</p>}
      <details>
        <summary>Calling limits and opt-outs</summary>
        {health && (
          <p>
            Up to {health.dayLimit} recipients a day and {health.cohortLimit} per list.{" "}
            {health.lastSync && `Last results check ${new Date(health.lastSync).toLocaleString()}.`}
          </p>
        )}
        <p>
          Block a number for future calls and lists. For lists already sent, add the number to
          Sarvam’s DND list too.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void block();
          }}
        >
          <input
            type="tel"
            aria-label="Number to block"
            placeholder="+91 98765 43210"
            required
            autoComplete="off"
            value={phone}
            disabled={saving}
            onChange={(e) => {
              setPhone(e.target.value.replace(/[\s()-]/g, ""));
              setNotice("");
            }}
          />
          <button type="submit" disabled={!internationalNumber.test(phone) || saving}>
            {saving ? "Blocking…" : "Block number"}
          </button>
        </form>
        {notice && <p role="status">{notice}</p>}
      </details>
    </section>
  );
}
