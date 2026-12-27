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

import { ArrowUpRight, AudioLines, BookOpen, Check, KeyRound, PhoneOutgoing } from "lucide-react";
import { useEffect, useState } from "react";
import type { CallRequest } from "./DirectCall";
import { useTranslation } from "./Language";
import "./voice-connection.css";

const blank = {
  org: "",
  workspace: "",
  agent: "",
  version: 1,
  connection: "",
  caller: "",
  dailyLimit: 1,
  live: false,
};
type Settings = {
  available?: boolean;
  managed?: boolean;
  live?: boolean;
  canDial?: boolean;
  revision?: string;
  profile?: typeof blank;
};
const fields = [
  ["org", "Organization ID", "org_id"],
  ["workspace", "Workspace ID", "workspace_id"],
  ["agent", "Agent ID", "app_id"],
  ["version", "Agent version", "app_version"],
  ["connection", "Connection ID", "connection_id"],
  ["caller", "Outbound number", "agent_phone_number"],
] as const;
export function VoiceConnection({
  request,
  refresh,
}: {
  request: CallRequest;
  refresh: () => void;
}) {
  const t = useTranslation();
  const [data, setData] = useState<Settings>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [remove, setRemove] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    request<Settings>("voice", undefined, controller.signal)
      .then(setData)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [request]);
  useEffect(() => {
    if (notice || error)
      document.querySelector(".voice-connection p[role]")?.scrollIntoView({ block: "nearest" });
  }, [notice, error]);
  const values = data?.profile ?? blank;
  async function save(form: FormData | null) {
    if (!data || busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const profile = form
        ? {
            ...Object.fromEntries(form.entries()),
            version: Number(form.get("version")),
            dailyLimit: Number(form.get("dailyLimit")),
            live: form.has("live"),
          }
        : null;
      await request("voice", { revision: data.revision, profile });
      setData(await request<Settings>("voice"));
      setRemove(false);
      setNotice(
        form
          ? "Agent verified and saved. Check your outbound connection in Sarvam before calling."
          : "Voice connection removed.",
      );
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="workspace voice-connection">
      <div className="voice-heading">
        <div>
          <h1>Sarvam Voice Agents</h1>
          <p>
            Use your own agent and outbound number for voice surveys. Your Sarvam workspace covers
            usage.
          </p>
        </div>
        <a className="return-link" target="_blank" rel="noreferrer" href="/docs/#voice">
          <BookOpen />
          Setup guide
        </a>
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data ? (
        !error && <p>{t("Loading…")}</p>
      ) : data.managed ? (
        <section>
          <h2>
            <Check />
            Managed by this deployment
          </h2>
          <p>
            Your operator connection is configured on the server.{" "}
            {data.live
              ? "Check calling limits and opt-outs before placing a call."
              : "Live calling is off."}
          </p>
          <a href="#calls" className="return-link">
            {t("Call history")}
          </a>
        </section>
      ) : !data.available ? (
        <section>
          <h2>Connection storage unavailable</h2>
          <p>
            Ask the host to configure HTTPS and a persistent dispatch key. You can still practice in
            the builder.
          </p>
        </section>
      ) : (
        <form
          key={data.revision ?? "new"}
          onSubmit={(e) => {
            e.preventDefault();
            void save(new FormData(e.currentTarget));
          }}
        >
          <fieldset disabled={busy}>
            {data.profile && (
              <section>
                <h2>
                  <Check /> Connected to agent v{values.version}
                </h2>
                <p>
                  {!data.canDial
                    ? "The host has turned off paid calls."
                    : values.live
                      ? "Paid calls are enabled. Check calling limits before you dial."
                      : "Paid calls are off. You can review a call without dialing."}{" "}
                  <a className="return-link" href="#surveys">
                    {t("Surveys")} →
                  </a>
                </p>
              </section>
            )}
            <section>
              <h2>
                <KeyRound />
                Workspace key
              </h2>
              <p>
                In the same Sarvam workspace, open{" "}
                <a
                  className="return-link"
                  href="https://indus.sarvam.ai/samvaad/settings/api-key"
                  target="_blank"
                  rel="noreferrer"
                >
                  Settings → API keys <ArrowUpRight />
                </a>{" "}
                and choose <strong>Create API key</strong>. Save the full key securely before
                closing the dialog. The list only shows a prefix. For drafting and translation,
                connect a separate key under{" "}
                <a className="return-link" href="#models">
                  {t("AI models")}
                </a>
                .
              </p>
              <label>
                Voice Agents API key
                <input
                  required
                  name="key"
                  type="password"
                  maxLength={1024}
                  autoComplete="new-password"
                  placeholder={
                    data.profile ? "Re-enter your key to save changes" : "Paste your workspace key"
                  }
                />
              </label>
              <small>Encrypted on the server. Boli never displays a saved key.</small>
            </section>
            <section>
              <h2>
                <AudioLines />
                Agent and phone line
              </h2>
              <p>
                Open{" "}
                <a
                  className="return-link"
                  href="https://indus.sarvam.ai/samvaad/deploy/with-code/recipes/campaigns"
                  target="_blank"
                  rel="noreferrer"
                >
                  Deploy with code → Batch outbound calling <ArrowUpRight />
                </a>
                . Select your agent, committed version, connection and phone number. Copy the{" "}
                <a className="return-link" href="/docs/#connect" target="_blank" rel="noreferrer">
                  values from the example request
                </a>{" "}
                without running it. Use the caller line from <code>phone_numbers</code>.
              </p>
              <div className="voice-grid">
                {fields.map(([name, label, example]) => (
                  <label key={name}>
                    {label}
                    <input
                      required
                      name={name}
                      defaultValue={values[name]}
                      type={name === "version" ? "number" : name === "caller" ? "tel" : "text"}
                      min={1}
                      maxLength={128}
                      dir="ltr"
                      placeholder={name === "caller" ? "+91…" : example}
                    />
                    <small>{example}</small>
                  </label>
                ))}
              </div>
            </section>
            <section>
              <h2>
                <PhoneOutgoing />
                Outbound calls
              </h2>
              <label>
                Daily recipient limit (IST)
                <input
                  required
                  name="dailyLimit"
                  type="number"
                  min={1}
                  max={1000}
                  defaultValue={values.dailyLimit}
                />
              </label>
              <label className="voice-toggle">
                <input
                  type="checkbox"
                  name="live"
                  disabled={!data.canDial}
                  defaultChecked={data.canDial && values.live}
                />
                Enable paid calls on my Sarvam line
              </label>
              <small>
                {data.canDial
                  ? "Leave this off to rehearse first. Every call still requires review and consent."
                  : "Live calls are off for this deployment."}
              </small>
            </section>
            <div className="voice-actions">
              {data.profile &&
                (remove ? (
                  <>
                    <button type="button" onClick={() => setRemove(false)}>
                      {t("Cancel")}
                    </button>
                    <button type="button" onClick={() => void save(null)}>
                      Confirm removal
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setRemove(true)}>
                    Remove connection
                  </button>
                ))}
              {!remove && (
                <button className="cta" type="submit">
                  {busy ? "Verifying…" : "Verify and save"}
                </button>
              )}
            </div>
            <small>
              Verification checks the agent without dialing. It cannot confirm carrier delivery.
            </small>
          </fieldset>
        </form>
      )}
    </main>
  );
}
