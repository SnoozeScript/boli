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

import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  BookOpen,
  Check,
  CircleCheck,
  KeyRound,
  Pencil,
  PhoneOutgoing,
  UsersRound,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CallRequest } from "./DirectCall";
import { useTranslation } from "./Language";
import { connectStep, VoiceSetup } from "./VoiceSetup";
import "./voice-connection.css";
import "./voice-form.css";
import "./voice-summary.css";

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
  local?: boolean;
  managed?: boolean;
  live?: boolean;
  canDial?: boolean;
  revision?: string;
  profile?: typeof blank;
};
const fields = [
  ["org", "Organization ID", "org_id", "URL segment after /orgs/"],
  ["workspace", "Workspace ID", "workspace_id", "URL segment after /workspaces/"],
  ["agent", "Agent ID", "app_id", "app_config → app_id"],
  ["version", "Agent version", "app_version", "app_version · enter 1 for v1"],
  ["connection", "Connection ID", "connection_id", "connection_configs → connection_id"],
  ["caller", "Outbound number", "+91…", "Caller line from phone_numbers"],
] as const;

function fieldError(input: HTMLInputElement) {
  if (input.validity.valid) return;
  if (input.validity.valueMissing && !input.validity.badInput) return "Required";
  switch (input.name) {
    case "caller":
      return "Use + and 8–15 digits, including the country code. Omit spaces.";
    case "version":
      return "Enter a whole number starting at 1.";
    case "dailyLimit":
      return "Use a whole number from 1 to 1,000.";
    case "key":
      return "Paste the full workspace key without spaces.";
    default:
      return "Use only letters, digits, underscores and hyphens.";
  }
}

export function ConnectionSummary({
  profile,
  canDial,
  local,
  edit,
  saved,
}: {
  profile: typeof blank;
  canDial?: boolean;
  local?: boolean;
  edit: () => void;
  saved?: boolean;
}) {
  // Sarvam app IDs commonly end with two groups of random hex digits.
  // Don't use opaque IDs or workspace details as a display name.
  const name = profile.agent
    .match(/^([a-z][a-z0-9_-]*?)-[a-f0-9]{8}-[a-f0-9]{4}$/i)?.[1]
    ?.replace(/[-_]+/g, " ")
    .trim();
  const paid = local
    ? "Off locally"
    : !canDial && profile.live
      ? "Paused by host"
      : profile.live
        ? "On"
        : "Off";
  return (
    <section className="voice-summary" aria-label="Saved connection">
      <div className="voice-identity">
        <span className="voice-symbol">
          <AudioLines aria-hidden="true" />
        </span>
        <div>
          <h2>
            {name || "Voice agent"} <span>v{profile.version}</span>
          </h2>
          <p aria-live="polite">
            {saved
              ? "Agent verified and saved. No call was placed."
              : "Sarvam verified access to this agent."}
          </p>
        </div>
        <span className="voice-connected">
          <CircleCheck aria-hidden="true" /> Connected
        </span>
      </div>
      <dl>
        <div>
          <dt>
            <PhoneOutgoing aria-hidden="true" /> Outbound number
          </dt>
          <dd>
            <bdi dir="ltr">•••• {profile.caller.slice(-4)}</bdi>
          </dd>
        </div>
        <div>
          <dt>
            <Wallet aria-hidden="true" /> Paid calls
          </dt>
          <dd>{paid}</dd>
        </div>
        <div>
          <dt>
            <UsersRound aria-hidden="true" /> Daily limit (IST)
          </dt>
          <dd>
            {profile.dailyLimit} {profile.dailyLimit === 1 ? "recipient" : "recipients"}
          </dd>
        </div>
      </dl>
      <div className="voice-summary-actions">
        <button type="button" onClick={edit}>
          <Pencil aria-hidden="true" /> Edit connection
        </button>
        <a className="cta" href="#surveys">
          Open surveys <ArrowRight aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}

export function VoiceConnection({
  request,
  refresh,
  changes = 0,
}: {
  request: CallRequest;
  refresh: () => void;
  changes?: number;
}) {
  const t = useTranslation();
  const [data, setData] = useState<Settings>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loaded, setLoaded] = useState(changes);
  const heading = useRef<HTMLHeadingElement>(null);
  const stale = changes !== loaded;
  const reload = !data || stale;
  useEffect(() => {
    if (!reload || busy || dirty || error) return;
    const controller = new AbortController();
    request<Settings>("voice", undefined, controller.signal)
      .then((settings) => {
        if (controller.signal.aborted) return;
        setData(settings);
        setStep(0);
        setEditing(false);
        setLoaded(changes);
        if (stale) setNotice("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [request, changes, reload, busy, dirty, error, stale]);
  useEffect(() => {
    if (error || stale)
      document
        .querySelector(".voice-connection [role=alert]")
        ?.scrollIntoView({ block: "nearest" });
  }, [error, stale]);
  function showEditor(open: boolean) {
    setEditing(open);
    setDirty(false);
    setError("");
    setNotice("");
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest(".workspace-pane")?.scrollTo(0, 0);
  }

  async function save(form: FormData | null) {
    if (!data?.available || busy || stale || (!editing && step !== connectStep)) return;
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
      refresh();
      // Unmount the password input even if the follow-up read fails.
      setData(undefined);
      showEditor(false);
      setStep(0);
      setNotice(form ? "Agent verified and saved." : "Voice connection removed.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  function onEdit() {
    setDirty(true);
    setNotice("");
    setError("");
  }
  return (
    <main className="workspace voice-connection">
      <div className="voice-heading">
        <h1 ref={heading} tabIndex={-1}>
          {editing ? "Edit connection" : "Sarvam Voice Agents"}
        </h1>
        <a className="return-link" target="_blank" rel="noreferrer" href="/docs/#voice">
          <BookOpen />
          Setup guide
        </a>
      </div>
      {error && (
        <p role="alert">
          {notice && !data ? `${notice} ` : ""}
          {error}
        </p>
      )}
      {notice && data && !data.profile && !stale && <p role="status">{notice}</p>}
      {stale && dirty && !busy && (
        <p role="alert">
          This connection changed in another tab.{" "}
          <button type="button" onClick={() => showEditor(false)}>
            Discard edits and reload
          </button>
        </p>
      )}
      {!data || (stale && !dirty) ? (
        error ? (
          <button className="voice-retry" type="button" onClick={() => setError("")}>
            {t("Try again")}
          </button>
        ) : (
          <p>{t("Loading…")}</p>
        )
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
      ) : data.profile ? (
        editing ? (
          <div className="voice-content">
            <ConnectionForm
              key={data.revision}
              data={data}
              busy={busy}
              locked={stale}
              save={save}
              cancel={() => showEditor(false)}
              onEdit={onEdit}
            />
          </div>
        ) : (
          <ConnectionSummary
            profile={data.profile}
            local={data.local}
            canDial={data.canDial}
            edit={() => showEditor(true)}
            saved={!!notice}
          />
        )
      ) : (
        <VoiceSetup
          step={step}
          busy={busy || stale}
          go={(next) => {
            setStep(next);
            setError("");
            setNotice("");
          }}
        >
          {(back) => (
            <ConnectionForm
              data={data}
              busy={busy}
              locked={stale}
              save={save}
              back={back}
              onEdit={onEdit}
            />
          )}
        </VoiceSetup>
      )}
    </main>
  );
}

export function ConnectionForm({
  data,
  busy,
  locked = false,
  save,
  back,
  cancel,
  onEdit,
}: {
  data: Settings;
  busy: boolean;
  locked?: boolean;
  save: (form: FormData | null) => void;
  back?: () => void;
  cancel?: () => void;
  onEdit?: () => void;
}) {
  const t = useTranslation();
  const [remove, setRemove] = useState(false);
  const [ready, setReady] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const values = data.profile ?? blank;
  function validate(input: HTMLInputElement) {
    const name = input.name;
    const message = fieldError(input);
    if (errors[name] !== message) setErrors((current) => ({ ...current, [name]: message }));
  }
  return (
    <form
      className="voice-form"
      onChange={(e) => {
        // Leave the key in the password input until the user explicitly submits.
        setReady(e.currentTarget.matches(":valid"));

        setRemove(false);
        onEdit?.();
        if (e.target instanceof HTMLInputElement && errors[e.target.name]) validate(e.target);
      }}
      onBlur={(e) => {
        if (e.target instanceof HTMLInputElement && !busy) validate(e.target);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (
          data.available &&
          !busy &&
          !locked &&
          !remove &&
          ready &&
          e.currentTarget.checkValidity()
        )
          save(new FormData(e.currentTarget));
      }}
    >
      <fieldset disabled={busy || locked}>
        {!data.available && (
          <section className="voice-preview">
            <h2>Preview only</h2>
            <p>Key entry and saving require HTTPS and a persistent dispatch key on the server.</p>
            <a className="return-link" href="/docs/#connect" target="_blank" rel="noreferrer">
              Connection guide <ArrowUpRight />
            </a>
          </section>
        )}
        {data.local && !data.profile && (
          <section className="voice-preview">
            <h2>Local setup</h2>
            <p>
              Verification contacts Sarvam. Your connection stays on this machine. Calls are off.
            </p>
          </section>
        )}
        <div className="voice-form-columns">
          <section className="voice-line">
            <h2>
              <AudioLines />
              Agent and phone line
            </h2>
            {!data.profile && (
              <p>
                Open{" "}
                <a
                  className="return-link"
                  href="https://indus.sarvam.ai/samvaad/deploy/with-code/recipes/campaigns"
                  target="_blank"
                  rel="noreferrer"
                >
                  Batch outbound calling <ArrowUpRight />
                </a>
                . In <strong>Quickstart</strong>, select your agent, committed version, connection
                and number. Copy the{" "}
                <a className="return-link" href="/docs/#connect" target="_blank" rel="noreferrer">
                  example request values
                </a>
                . Running it could start a campaign.
              </p>
            )}
            <div className="voice-grid">
              {fields.map(([name, label, example, hint]) => (
                <label key={name}>
                  {label}
                  <input
                    required
                    name={name}
                    aria-invalid={!!errors[name]}
                    defaultValue={values[name]}
                    type={name === "version" ? "number" : name === "caller" ? "tel" : "text"}
                    min={name === "version" ? 1 : undefined}
                    max={name === "version" ? Number.MAX_SAFE_INTEGER : undefined}
                    maxLength={128}
                    dir="ltr"
                    placeholder={example}
                    pattern={
                      name === "caller"
                        ? "\\+[1-9][0-9]{7,14}"
                        : name === "version"
                          ? undefined
                          : "[A-Za-z0-9_\\-]{1,128}"
                    }
                  />
                  <small aria-live="polite">{errors[name] ?? hint}</small>
                </label>
              ))}
            </div>
          </section>
          <div className="voice-options">
            <section>
              <h2>
                <KeyRound />
                Workspace key
              </h2>
              {data.profile ? (
                <p>
                  Re-enter your key to verify changes. Your existing connection stays active until
                  then.
                </p>
              ) : (
                <p>
                  In the same workspace, open{" "}
                  <a
                    className="return-link"
                    href="https://indus.sarvam.ai/samvaad/settings/api-key"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Settings → API keys <ArrowUpRight />
                  </a>{" "}
                  and choose <strong>Create API key</strong>. Store the full key securely before
                  closing.
                </p>
              )}
              <label>
                Voice Agents API key
                <input
                  required
                  disabled={!data.available}
                  name="key"
                  type="password"
                  aria-invalid={!!errors.key}
                  pattern="[!-~]{1,1024}"
                  maxLength={1024}
                  autoComplete="new-password"
                  placeholder={
                    !data.available
                      ? "Key entry unavailable in preview"
                      : data.profile
                        ? "Re-enter your key to save changes"
                        : "Paste your workspace key"
                  }
                />
                {errors.key && <small aria-live="polite">{errors.key}</small>}
              </label>
            </section>
            <section>
              <h2>
                <PhoneOutgoing />
                Outbound calls
              </h2>
              <label className="voice-limit">
                Daily recipient limit (IST)
                <input
                  required
                  name="dailyLimit"
                  type="number"
                  aria-invalid={!!errors.dailyLimit}
                  min={1}
                  max={1000}
                  defaultValue={values.dailyLimit}
                />
                {errors.dailyLimit && <small aria-live="polite">{errors.dailyLimit}</small>}
              </label>
              <label className="voice-paid">
                <input
                  type="checkbox"
                  name="live"
                  disabled={!data.canDial || !data.available}
                  defaultChecked={data.canDial && values.live}
                />
                Enable paid calls on my Sarvam line
              </label>
              <small>
                {data.canDial
                  ? "Sarvam bills your workspace. Leave this off to preview calls."
                  : "Live calls are off for this deployment."}
              </small>
            </section>
          </div>
        </div>
        <div className="voice-actions">
          {back && !remove && (
            <button type="button" onClick={back}>
              <ArrowLeft /> Back
            </button>
          )}
          <small aria-live="polite">
            {remove ? (
              busy ? (
                "Removing connection…"
              ) : (
                "Removing the connection won’t cancel calls already sent to Sarvam."
              )
            ) : busy ? (
              "Sending a test request to Sarvam without dialing…"
            ) : (
              <>
                {data.available && !data.profile && !ready && (
                  <strong>Complete all required fields. </strong>
                )}
                Verify and save sends a test request to Sarvam without dialing. Boli saves only
                after success.
              </>
            )}
          </small>
          {data.profile &&
            (remove ? (
              <>
                <button type="button" onClick={() => setRemove(false)}>
                  {t("Cancel")}
                </button>
                <button type="button" className="voice-remove" onClick={() => save(null)}>
                  Confirm removal
                </button>
              </>
            ) : (
              <button type="button" className="plain voice-remove" onClick={() => setRemove(true)}>
                Remove connection
              </button>
            ))}
          {cancel && !remove && (
            <button type="button" onClick={cancel}>
              {t("Cancel")}
            </button>
          )}
          {!remove && (
            <button className="cta" type="submit" disabled={!data.available || !ready || busy}>
              {busy ? "Verifying…" : "Verify and save"}
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
