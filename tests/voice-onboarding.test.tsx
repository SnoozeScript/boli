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

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { callingLanguages } from "../src/shared";
import { CallingSettings, ConnectionForm, ConnectionSummary } from "../src/web/VoiceConnection";
import { connectStep, VoiceSetup } from "../src/web/VoiceSetup";

function guide(step: number) {
  return renderToStaticMarkup(
    <VoiceSetup step={step} go={() => {}} busy={false}>
      {() => <div>Connection details</div>}
    </VoiceSetup>,
  );
}

test("four setup steps take a new account from agent creation to connection without needing a survey", () => {
  const intro = guide(0);
  expect(intro).toContain("Create from scratch");
  expect(intro).toContain("I already have an agent");
  expect(intro).toContain('href="https://indus.sarvam.ai/samvaad/build/my-agents"');
  expect(intro).toContain('aria-current="step"');
  const prompts = guide(1);
  for (const name of ["Greeting", "Agent prompt", "survey_answers extraction"])
    expect(prompts).toContain(`aria-label="Copy ${name}"`);
  expect(prompts).toContain("digits only, no words or units");
  expect(prompts).toContain("variable chips");
  const voice = guide(2);
  expect(voice).toContain("Auto-detected language switch</dt><dd>Off</dd>");
  expect(voice).toContain(callingLanguages.join(", "));
  expect(voice).toContain("Commit agent");
  expect(connectStep).toBe(3);
  expect(guide(connectStep)).toContain("Connection details");
  for (const page of [intro, prompts, voice, guide(connectStep)]) {
    expect(page).not.toContain("Test agent");
    expect(page).not.toContain("Village water");
    expect(page).not.toContain('aria-label="Copy survey_questions"');
    expect(page).toContain('aria-label="Voice agent setup"');
  }
});

test("connection preview disables credentials and saving, fresh profiles start with paid calls off", () => {
  const render = (available: boolean) =>
    renderToStaticMarkup(
      <ConnectionForm data={{ available, canDial: true }} busy={false} save={() => {}} />,
    );
  const preview = render(false);
  expect(preview).toContain("Preview only");
  expect(preview.match(/<input[^>]+type="password"[^>]+>/)?.[0]).toContain("disabled");
  expect(preview.match(/<button[^>]+type="submit"[^>]*>/)?.[0]).toContain("disabled");
  const ready = render(true);
  expect(ready).not.toContain("Preview only");
  expect(ready).toContain("phone_numbers");
  expect(ready).not.toContain('href="#models"');
  expect(ready).not.toContain("Translation uses");
  expect(ready).toContain("Verify and save");
  expect(ready).toContain("sends a test request to Sarvam without dialing");
  expect(ready.match(/<button[^>]+type="submit"[^>]*>/)?.[0]).toContain("disabled");
  expect(ready).not.toContain("checked");
  expect(ready).toContain('name="dailyLimit" value="1"');
});

const profile = {
  org: "private-org",
  workspace: "private-workspace",
  agent: "Demo-Agent-a1b2c3e4-f678",
  version: 3,
  connection: "private-line",
  caller: "+12025550123",
  dailyLimit: 1,
  live: false,
};

test("a saved connection focuses on the agent and next action without exposing configuration", () => {
  const html = renderToStaticMarkup(
    <ConnectionSummary profile={profile} canDial edit={() => {}} />,
  );
  for (const label of [
    "Connected",
    "Demo Agent",
    "v3",
    "•••• 0123",
    "Paid calls",
    "Off",
    "1 recipient",
    "Edit connection",
    "Open surveys",
    'href="#surveys"',
  ])
    expect(html).toContain(label);
  for (const hidden of [
    profile.caller,
    profile.org,
    profile.workspace,
    profile.connection,
    profile.agent,
    "<input",
    "Verify and save",
    "Remove connection",
    "Create agent",
  ])
    expect(html).not.toContain(hidden);
});

test("paid status distinguishes an enabled connection from a deployment pause", () => {
  const enabled = { ...profile, agent: "opaque_id", live: true, dailyLimit: 2 };
  const html = (canDial: boolean) =>
    renderToStaticMarkup(<ConnectionSummary profile={enabled} canDial={canDial} edit={() => {}} />);
  expect(html(true)).toContain(">On<");
  expect(html(true)).toContain("2 recipients");
  expect(html(true)).not.toContain("opaque_id");
  expect(html(false)).toContain("Paused by host");
});

test("editing explains version-only key reuse and requires a key for other changes", () => {
  const html = renderToStaticMarkup(
    <ConnectionForm
      data={{ available: true, canDial: true, profile }}
      busy={false}
      save={() => {}}
      cancel={() => {}}
    />,
  );
  expect(html).toContain(profile.agent);
  expect(html).toContain("Remove connection");
  expect(html).toContain("Cancel");
  expect(html).not.toContain("Create API key");
  expect(html).toContain("verify it with your saved key");
  const key = html.match(/<input[^>]+type="password"[^>]*>/)?.[0];
  expect(key).toContain("required");
  expect(key).not.toContain("value=");
  expect(html.match(/<button[^>]+type="submit"[^>]*>/)?.[0]).toContain("disabled");
});

test("calling settings only offer the paid switch and the host-limited daily allowance", () => {
  const html = renderToStaticMarkup(
    <CallingSettings
      profile={profile}
      max={12}
      canDial
      busy={false}
      locked={false}
      save={() => {}}
      cancel={() => {}}
      onEdit={() => {}}
    />,
  );
  expect(html.match(/<input/g)).toHaveLength(2);
  expect(html).toContain('name="live"');
  expect(html).toContain('max="12"');
  expect(html).toContain("Save settings");
  expect(html).not.toContain("password");
  expect(html).not.toContain(profile.caller);
});
