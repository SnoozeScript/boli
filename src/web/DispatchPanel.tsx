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

import { decimalDigits } from "../language";
import { useInterfaceLocale, useTranslation } from "./Language";
import "./dispatch.css";
import { ChevronRight, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { internationalNumber } from "../campaign-plan";
import type { Workspace } from "../shared";
import { CallLoader } from "./CallLoader";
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
  manage = false,
  agent,
  request,
}: {
  manage?: boolean;
  agent: NonNullable<Workspace["liveAgent"]>;
  request: CallRequest;
}) {
  const t = useTranslation();
  const uiLocale = useInterfaceLocale();

  const [health, setHealth] = useState<DispatchHealth>();
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | number>("");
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
      setNotice(reviewCampaigns ? reviewCampaigns : "Blocked for future Boli calls.");
      await check();
    } catch {
      setNotice("Couldn’t confirm the block. Check the number and try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="dispatch-panel" aria-label={t("Outbound controls")}>
      <div>
        <ShieldCheck aria-hidden="true" size={16} />
        <b>{t("Outbound only")}</b>
        <span>
          {t("Agent v")}
          {agent.version} · •••• {agent.phone.slice(-4)}
        </span>
      </div>
      {!health && !failed && <CallLoader compact />}
      {health && (
        <>
          <p>
            {health.callingHours} · {health.pending} {t("pending ·")} {health.uncertain}{" "}
            {t("to review ·")} {health.suppressed} {t("blocked")}
          </p>
          {health.reason && <p role="alert">{health.reason}</p>}
          {health.syncError && (
            <p role="status">
              {t("Result sync delayed. Sarvam will be checked again automatically.")}
            </p>
          )}
        </>
      )}
      {failed && <p role="alert">{t("Couldn’t verify outbound status.")}</p>}
      {!manage ? (
        <a className="dispatch-link" href="/calls/limits">
          {t("Calling limits and opt-outs")} <ChevronRight size={16} aria-hidden="true" />
        </a>
      ) : (
        <section className="dispatch-controls">
          <h3>{t("Overview")}</h3>
          {health && (
            <p>
              {t("Up to")} {health.dayLimit} {t("recipients a day and")} {health.cohortLimit}{" "}
              {t("per list.")}{" "}
              {health.lastSync &&
                `${t("Last results check")} ${new Date(health.lastSync).toLocaleString(uiLocale)}.`}
            </p>
          )}
          <h3>{t("Block number")}</h3>
          <p>
            {t(
              "Block a number for future calls and lists. For lists already sent, add the number to Sarvam’s DND list too.",
            )}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void block();
            }}
          >
            <input
              type="tel"
              aria-label={t("Number to block")}
              placeholder="+91 98765 43210"
              required
              autoComplete="off"
              value={phone}
              disabled={saving}
              onChange={(e) => {
                setPhone(decimalDigits(e.target.value).replace(/[\s()-]/g, ""));
                setNotice("");
              }}
            />
            <button type="submit" disabled={!internationalNumber.test(phone) || saving}>
              {saving ? t("Blocking…") : t("Block number")}
            </button>
          </form>
          {notice && (
            <p role="status">
              {typeof notice === "number"
                ? `${t("Blocked in Boli. Check")} ${notice} ${t("uploaded campaigns in Sarvam before the next dial.")}`
                : t(notice)}
            </p>
          )}
        </section>
      )}
    </section>
  );
}
