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
import { Footer, Header, Home } from "../src/web/pages";

test("the homepage leads directly to survey creation", () => {
  const html = renderToStaticMarkup(
    <>
      <Header home logout={() => {}} />
      <Home start={() => {}} />
    </>,
  );
  expect(html).toContain('href="/"');
  expect(html).toContain('href="/signin"');
  expect(html.split("</header>")[0]).not.toMatch(/home-menu|Setup guide|Watch demo/);
  expect(html).toContain("Surveys you can answer by phone.");
  expect(html).toContain("basic phone");
  expect(html.split("</header>")[0]).toMatch(
    /class="nav-github" href="https:\/\/github.com\/SnoozeScript\/boli".*<svg/,
  );
  expect(html).toContain('id="use-cases-heading">Use cases</h2>');
  expect(html).toContain('aria-label="Survey language"');
  expect(html).toContain("What survey would you like to generate?");
  expect(html).toContain("Generate draft");
  expect(html).not.toContain("Open builder");
  expect(html).not.toContain("lucide-arrow");
  expect(html).toContain("Watch demo");
  expect(html).not.toMatch(/<audio|<dialog|sample call/i);
});

test("the homepage shows the demo and three illustrated survey examples", () => {
  const html = renderToStaticMarkup(<Home start={() => {}} />);
  expect(html.match(/<video/g)).toHaveLength(1);
  expect(html).toContain('src="/demo/feedback.mp4"');
  expect(html).toContain('poster="/demo/feedback.webp"');
  expect(html).toContain('src="/demo/feedback.vtt"');
  expect(html).toContain('src="/demo/feedback-hi.vtt" srcLang="hi"');
  expect(html).toContain('controls=""');
  expect(html).not.toMatch(/Quick demo|How Boli works|demo-stage/);
  const cards = html.match(/<article>.*?<\/article>/g) ?? [];
  expect(cards).toHaveLength(3);
  for (const card of cards) expect(card.match(/<li>/g)).toHaveLength(3);
  for (const image of ["feedback", "skills", "ngo"]) {
    expect(html).toContain(`src="/use-cases/${image}.webp"`);
  }
});

test("signed-in users return to their workspace from the homepage", () => {
  const html = renderToStaticMarkup(
    <>
      <Header home user="Sam" logout={() => {}} />
      <Home start={() => {}} />
    </>,
  );
  expect(html.match(/href="\/dashboard"/g)).toHaveLength(1);
  expect(html).not.toContain("/signup");
  expect(html).not.toContain("Sign out");
});

test("the workspace links to the dashboard, account settings and sign-out control", () => {
  const html = renderToStaticMarkup(<Header home={false} user="Sam" logout={() => {}} />);
  expect(html).toContain('href="/dashboard"');
  expect(html).toContain('href="/account"');
  expect(html).toContain("Sign out");
});

test("the footer keeps resources and omits account, tools and the repository link", () => {
  const html = renderToStaticMarkup(<Footer />);
  for (const path of [
    "/",
    "/docs/",

    "https://github.com/SnoozeScript/boli/issues",
    "/THIRD_PARTY_NOTICES.md",
  ])
    expect(html).toContain(`href="${path}"`);
  expect(html).toContain('href="/docs/">Docs</a>');
  expect(html).not.toContain("/docs/help");
  expect(html.match(/class="footer-group"/g)).toHaveLength(1);
  expect(html).not.toMatch(/Watch demo|Tools|Account|Get started|GitHub|Setup guide/);
  expect(html).toContain("Sarvam Year-End Hackathon");
});

test("the walkthrough has synchronized Hindi and English tracks for all five replies", async () => {
  const readTrack = (name: string) =>
    Bun.file(new URL(`../src/web/public/demo/${name}.vtt`, import.meta.url)).text();
  const hindi = await readTrack("feedback-hi");
  const english = await readTrack("feedback");
  const cues = (track: string) => track.split("\n").filter((line) => line.includes(" --> "));
  expect(cues(hindi)).toEqual(cues(english));
  expect(hindi.match(/^प्रतिभागी —/gm)).toHaveLength(5);
  expect(english.match(/^Participant —/gm)).toHaveLength(5);
});
