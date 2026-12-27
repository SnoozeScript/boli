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
import { blank, type Form } from "../src/builder";
import { SarvamTest } from "../src/web/builder/Agent";
import { AgentSetup } from "../src/web/builder/AgentSetup";
import { CampaignStats, campaignPollDelay, campaignStatus } from "../src/web/builder/Campaigns";

const form: Form = {
  title: "Transport",
  language: "Hindi",
  fields: [{ ...blank("Do you agree?", "q1"), kind: "yesno" }, blank("How was your ride?", "q2")],
};

test("agent setup distinguishes answering in another language from requesting a switch", () => {
  const setup = (turnTools: boolean) =>
    renderToStaticMarkup(<AgentSetup live form={form} turnTools={turnTools} close={() => {}} />);
  const agent = setup(false);
  expect(agent).toContain("record it once and ask the next eligible question");
  expect(agent).toContain("survey_answers");
  expect(agent).toContain("digits only, no words or units");
  expect(agent).toContain("Omit ambiguous or mismatched units");
  expect(agent).toContain("last clear correction");
  expect(agent).toContain("answer_2&quot;:&quot;3&quot;");
  expect(agent).toContain("Include in context");
  expect(agent).toContain('href="/docs/#connect"');
  const tools = setup(true);
  expect(tools).toContain("enable language switching and automatic detection");
  expect(tools).toContain("detected language in language");
  expect(tools).toContain("survey_turn");
  expect(tools).toContain("prompt_language");
  expect(tools).not.toContain("survey_answers");
});

test("rehearsal identifies the published agent, consent mode, mic use, cost and session limit", () => {
  const render = (turnTools: boolean, current = form) =>
    renderToStaticMarkup(
      <SarvamTest form={current} settings={{ version: 14, turnTools }} practice={() => {}} />,
    );
  const html = render(true);
  for (const copy of [
    "v14",
    "Hindi",
    "Use Q1",
    "Start rehearsal",
    "microphone",
    "Charges may apply",
    "five minutes",
    "No phone number is dialed",
  ])
    expect(html).toContain(copy);
  expect(html).not.toContain("Place paid call");
  expect(html).not.toContain("Sarvam console test");
  const panel = renderToStaticMarkup(
    <SarvamTest
      form={form}
      settings={{ version: 14, turnTools: false, consoleTest: true }}
      practice={() => {}}
    />,
  );
  for (const label of [
    "Sarvam console test",
    "Create run ID",
    "boli_run_id",
    "20 minutes",
    "Use Q1",
  ])
    expect(panel).toContain(label);
  expect(render(false)).not.toContain("Use Q1");
  expect(
    render(true, {
      ...form,
      fields: [{ ...blank("Do you agree?"), kind: "yesno", participation: true }],
    }),
  ).not.toContain("Use Q1");
  expect(render(true, { ...form, language: "Bodo" })).toContain("disabled");
});

test("campaign polling distinguishes a pending import from a scheduled campaign and a terminal job", () => {
  const campaign = {
    id: "sample",
    name: "Customers",
    start: "2099-01-01T10:00:00Z",
    end: "2099-01-01T10:30:00Z",
    status: "queued",
    state: "queued",
    phase: "create",
    recipients: 10,
    attempts: 8,
    connected: 6,
    responses: 5,
    completed: 3,
    partial: 2,
  };
  const html = renderToStaticMarkup(<CampaignStats campaign={campaign} />);
  expect(html).toContain("3 complete");
  expect(html).toContain("2 partial");
  expect(campaignStatus(campaign)).toBe("Queued");
  expect(campaignPollDelay(campaign)).toBe(5000);
  expect(campaignStatus({ ...campaign, phase: "upload" })).toBe("Importing recipients");
  const imported = { ...campaign, phase: "poll", status: "scheduled · Import completed" };
  expect(campaignStatus(imported)).toBe("Scheduled · Import completed");
  expect(campaignPollDelay(imported)).toBe(60_000);
  expect(campaignPollDelay({ ...imported, status: "active", start: "2000-01-01T10:00:00Z" })).toBe(
    15_000,
  );
  expect(campaignStatus({ ...campaign, state: "uncertain" })).toBe("Delivery uncertain");
  for (const state of ["blocked", "rejected", "uncertain", "review", "finished"])
    expect(campaignPollDelay({ ...campaign, state })).toBeUndefined();
});
