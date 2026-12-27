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
import { ConnectionForm } from "../src/web/VoiceConnection";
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
  expect(voice).toContain("Auto-detected language switch");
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
