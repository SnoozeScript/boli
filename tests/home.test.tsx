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

test("the homepage leads directly to survey creation and setup", () => {
  const html = renderToStaticMarkup(
    <>
      <Header home logout={() => {}} />
      <Home start={() => {}} />
    </>,
  );
  expect(html).toContain('href="#home"');
  expect(html).toContain('href="#signin"');
  expect(html.split("</header>")[0]).not.toMatch(/home-menu|GitHub|Setup guide|Watch demo/);
  expect(html).toContain("Surveys you can answer by phone.");
  expect(html).toContain("basic phone");
  expect(html).toContain('aria-label="Survey language"');
  expect(html).toContain("What would you like to ask?");
  expect(html).toContain("Open builder");
  expect(html).not.toContain("lucide-arrow");
  expect(html).toContain("Watch demo");
  expect(html).not.toMatch(/<audio|<dialog|sample call/i);
});

test("the homepage explains the workflow and links to each setup topic", () => {
  const html = renderToStaticMarkup(<Home start={() => {}} />);
  expect(html.match(/<video/g)).toHaveLength(1);
  expect(html).toContain('src="/demo/feedback.mp4"');
  expect(html).toContain('poster="/demo/feedback.webp"');
  expect(html).toContain('src="/demo/feedback.vtt"');
  expect(html).toContain('src="/demo/feedback-hi.vtt" srcLang="hi"');
  expect(html).toContain('controls=""');
  expect(html).not.toMatch(/Quick demo|How Boli works|demo-stage/);
  for (const topic of ["test", "languages", "connect"]) {
    expect(html).toContain(`href="/docs/#${topic}"`);
  }
});

test("signed-in users return to their workspace from the homepage", () => {
  const html = renderToStaticMarkup(
    <>
      <Header home user="Sam" logout={() => {}} />
      <Home start={() => {}} />
    </>,
  );
  expect(html.match(/href="#dashboard"/g)).toHaveLength(1);
  expect(html).not.toContain("#signup");
  expect(html).not.toContain("Sign out");
});

test("the workspace links to the dashboard, account settings and sign-out control", () => {
  const html = renderToStaticMarkup(<Header home={false} user="Sam" logout={() => {}} />);
  expect(html).toContain('href="#dashboard"');
  expect(html).toContain('href="#account"');
  expect(html).toContain("Sign out");
});

test("the footer links to account actions, the player, tools and resources", () => {
  const html = renderToStaticMarkup(<Footer />);
  for (const path of [
    "#home",
    "#signup",
    "#signin",
    "/docs/",
    "/docs/#models",
    "/docs/#voice",
    "/docs/#languages",
    "/docs/#results",
    "/docs/#help",
    "https://github.com/SnoozeScript/boli",
    "https://github.com/SnoozeScript/boli/issues",
  ]) {
    expect(html).toContain(`href="${path}"`);
  }
  expect(html).toMatch(
    /class="footer-intro".*class="footer-github".*<svg.*GitHub.*class="footer-group"/,
  );
  expect(html.match(/<svg/g)).toHaveLength(1);
  expect(html).toContain('aria-controls="product-video"');
  expect(html).toContain("Watch demo");
  expect(html).toContain("Sarvam Year-End Hackathon");
  expect(html).toContain('href="/THIRD_PARTY_NOTICES.md"');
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

test("the signed-in footer links directly to workspace tools", () => {
  const html = renderToStaticMarkup(<Footer signedIn />);
  for (const page of ["dashboard", "studio", "account", "models", "voice", "responses"])
    expect(html).toContain(`href="#${page}"`);
  expect(html).not.toMatch(/#signup|#signin/);
});
