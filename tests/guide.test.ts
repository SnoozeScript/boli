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
import { agentPrompts } from "../src/agent-prompts";
import { callGreetings } from "../src/call-languages";
import { renderGuide } from "../src/web/guide";

const template = await Bun.file(
  new URL("../src/web/public/docs/index.html", import.meta.url),
).text();
const guide = renderGuide(template);
const local = guide.match(/<section id="local">[\s\S]*?<\/section>/)?.[0] ?? "";
const readme = await Bun.file(new URL("../README.md", import.meta.url)).text();

test("the setup guide and README point to reachable guide sections", () => {
  const ids = Array.from(guide.matchAll(/\bid="([^"]+)"/g), (match) => match[1]);
  expect(new Set(ids).size).toBe(ids.length);
  for (const section of ["voice", "prompts", "settings", "check-agent", "connect", "calls"]) {
    expect(ids).toContain(section);
    expect(guide).toContain(`href="/docs/${section}"`);
  }
  for (const [, target] of guide.matchAll(/<a[^>]*href="\/docs\/([^"]+)"/g))
    expect(ids).toContain(target);
  for (const [, target] of readme.matchAll(/boli\.snoozescript\.dev\/docs\/([\w-]+)/g))
    expect(ids).toContain(target);
});

test("the public guide embeds only the three reusable agent prompts", () => {
  expect(guide).not.toContain("%%BOLI_");
  expect(guide).toContain('href="/voice"');
  for (const value of Object.values(agentPrompts()))
    expect(guide).toContain(`<code>${value}</code>`);
  expect(guide).not.toContain("survey_turn");
  expect(() => renderGuide(template.replace("%%BOLI_extraction%%", ""))).toThrow("extraction");
});

test("choosing a greeting changes only the opening language", () => {
  const hindi = agentPrompts("Hindi");
  expect(hindi).toEqual({ ...agentPrompts(), greeting: callGreetings.Hindi });
  expect(hindi.instructions).toContain("@survey_title");
  expect(hindi.instructions).toContain("@survey_questions");
  expect(hindi.extraction).toContain("digits only, no words or units");
  expect(guide).not.toContain("Village water");
  expect(guide).not.toContain("hand pump");
});

test("the GitHub and star icons are visible before the count loads", () => {
  const repo = guide.match(/<a class="repo"[\s\S]*?<\/a>/)?.[0] ?? "";
  expect(repo.match(/<svg/g)).toHaveLength(2);
  expect(repo).not.toContain(" hidden");
});

test("guide topics, footer links and the Hindi demo work from the docs path", () => {
  const topics = guide.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? "";
  const targets = [...topics.matchAll(/href="\/docs\/([^"]+)"/g)].map((match) => match[1]);
  expect(targets).toEqual([...guide.matchAll(/<section id="([^"]+)"/g)].map((match) => match[1]));
  expect(guide).toContain('class="topic-pager"');
  expect(guide).toContain('src="/demo/feedback.mp4"');
  expect(guide).toContain('src="/demo/feedback-hi.vtt"');
  const footer = guide.split("<footer")[1];
  expect(footer).toContain('href="/docs/start">Docs</a>');
  expect(footer).not.toMatch(/Troubleshooting|Watch demo|Tools|Get started|GitHub/);
  for (const path of ["/", "/docs/start"]) expect(footer).toContain(`href="${path}"`);
});

test("the local setup excerpt matches the checked-in development defaults", async () => {
  const example = await Bun.file(new URL("../.env.example", import.meta.url)).text();
  const defaults = example
    .split("\n")
    .filter((line) =>
      /^(POSTGRES_PASSWORD|DATABASE_URL|BETTER_AUTH_SECRET|PUBLIC_URL|LIVE_CALLS)=/.test(line),
    );
  expect(defaults).toHaveLength(5);
  expect(defaults).toContain("LIVE_CALLS=false");
  expect(local).toContain("cp -n .env.example .env");
  expect(local).toContain(`<code>${defaults.join("\n")}</code>`);
});

test("deployment steps and checks are available within local setup", () => {
  expect(local).not.toContain("SETUP.md");
  expect(local).toContain('href="/docs/deployment"');
  for (const step of ["tests", "environment", "release", "https", "worker", "check"])
    expect(local).toContain(`id="deployment-${step}"`);
  expect(local).toContain("bun deploy/revision.ts");
  expect(local).toContain("$PUBLIC_URL/api/health");
});
