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
import { example } from "../src/web/example";
import { Footer, Header, Home } from "../src/web/pages";

test("the public navbar only links home and to signup", () => {
  const html = renderToStaticMarkup(<Header home logout={() => {}} />);
  expect(html.match(/<a /g)).toHaveLength(2);
  expect(html).toContain('href="#home"');
  expect(html).toContain('href="#signup"');
  expect(html).toContain("Get started");
});

test("the hero has multilingual greetings and a single survey action", () => {
  const html = renderToStaticMarkup(<Home signedIn={false} />);
  expect(html).toContain("the language people speak at home");
  for (const greeting of ["नमस्कार", "नमस्ते", "ನಮಸ್ಕಾರ", "নমস্কার"]) {
    expect(html).toContain(greeting);
  }
  expect(html.match(/<a /g)).toHaveLength(1);
  expect(html).not.toContain("GitHub");
  expect(html).toContain('href="#signup"');
  expect(html).not.toMatch(/practice|#demo|#studio|\d+ languages/i);
});

test("the hero plays one captioned demo in place and waits for the user to start it", () => {
  const html = renderToStaticMarkup(<Home signedIn={false} />);
  const hero = html.match(/<section class="hero".*?<\/section>/)?.[0] ?? "";
  const player = hero.match(/<video.*?<\/video>/)?.[0] ?? "";
  expect(hero).toContain('aria-controls="boli-film"');
  expect(hero).toContain('aria-label="Watch demo, 36 seconds"');
  expect(hero).toContain('aria-label="Close demo"');
  expect(hero).toContain('class="hero-film" hidden');
  expect(html.match(/<video /g)).toHaveLength(1);
  expect(player).toContain('id="boli-film"');
  expect(player).toContain('src="/demo/boli-demo.mp4"');
  expect(player).toMatch(/poster="[^"]+\.webp"/);
  expect(player).toContain('preload="none"');
  expect(player).toMatch(/playsinline/i);
  expect(player).toContain("controls");
  expect(player).not.toMatch(/autoplay/i);
  expect(player).toContain('kind="captions"');
  expect(player).toContain('src="/demo/en.vtt"');
});

test("the video shares a frame with its preview below the hero illustration", () => {
  const html = renderToStaticMarkup(<Home signedIn={false} />);
  const [scene, film] = html.split('<section class="film"');
  expect(scene).toContain('aria-label="Watch demo, 36 seconds"');
  expect(scene).not.toContain("<video");
  expect(film).toContain('aria-labelledby="film-title"');
  expect(film).toMatch(/class="film-frame".*class="film-poster".*<video id="boli-film"/);
});

test("the walkthrough opens on the call, between survey design and review", () => {
  const html = renderToStaticMarkup(<Home signedIn={false} />);
  expect(html.match(/aria-controls="survey-example"/g)).toHaveLength(3);
  expect(html.match(/aria-current="step"/g)).toHaveLength(1);
  expect(html).toContain('aria-current="step" aria-describedby="step-call"');
  expect(html).toContain("Write your questions");
  expect(html).toContain("Review the answers");
});

test("the sample call opens on the farmer’s digital skills request with an English translation", () => {
  const html = renderToStaticMarkup(<Home signedIn={false} />);
  const hindi = example("Hindi");
  expect(html).toContain(hindi.title);
  for (const question of [...hindi.questions, ...example("English").questions]) {
    expect(html).toContain(question);
  }
  expect(html).toContain('aria-label="Question 3" aria-pressed="true"');
  expect(html).toContain("Farmer");
  expect(html).toContain("मौसम का हाल जानने के लिए।");
  expect(html).toContain("To check the weather.");
  expect(html).toContain("घर से ही मंडी के भाव पता करना।");
  expect(html).toContain("How to check crop prices from home.");
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  expect(html).toContain('aria-label="Sample call language"');
  expect(html).toContain('data-value="hi"');
  expect(html).toContain(">Hindi<");
});

test("signed-in users return to their workspace from the homepage", () => {
  const html = renderToStaticMarkup(
    <>
      <Header home user="Sam" logout={() => {}} />
      <Home signedIn />
    </>,
  );
  expect(html.match(/href="#dashboard"/g)).toHaveLength(2);
  expect(html).not.toContain("#signup");
  expect(html).not.toContain("Sign out");
});

test("the workspace links to the dashboard, account settings and sign-out control", () => {
  const html = renderToStaticMarkup(<Header home={false} user="Sam" logout={() => {}} />);
  expect(html).toContain('href="#dashboard"');
  expect(html).toContain('href="#account"');
  expect(html).toContain("Sign out");
});

test("the shared footer links home, credits Sarvam and includes project resources", () => {
  const html = renderToStaticMarkup(<Footer />);
  expect(html).toContain("© 2026 SnoozeScript");
  expect(html).toContain('href="/THIRD_PARTY_NOTICES.md"');
  expect(html).toContain("Third-party notices");
  expect(html).toContain('href="#home"');
  expect(html).toContain('href="https://docs.sarvam.ai/voice-agents/overview"');
  expect(html).toContain('href="https://github.com/SnoozeScript/boli"');
  expect(html).toContain("Source code");
  expect(html).toContain("AGPL-3.0-or-later");
  expect(html).toContain('href="https://github.com/SnoozeScript/boli/blob/main/SETUP.md"');
  expect(html).toContain('href="https://github.com/SnoozeScript/boli/blob/main/LICENSE"');
  expect(html).toContain("Back to top");
});
