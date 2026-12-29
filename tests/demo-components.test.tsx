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
import { HeroFilm } from "../src/web/HeroFilm";
import { ProductDemo } from "../src/web/ProductDemo";
import { SurveyExample } from "../src/web/SurveyExample";
import { VoiceSample } from "../src/web/VoiceSample";

test("the Hindi sample loads on demand with captions", () => {
  const html = renderToStaticMarkup(<VoiceSample />);
  expect(html).toContain("Listen to a sample");
  expect(html).toMatch(/<audio[^>]*hand-pump\.mp3[^>]*preload="none"/);
  expect(html).toContain('src="/checkpoint2/hand-pump.vtt"');
  expect(html).not.toMatch(/autoplay/i);
});

test("the quick demo identifies the practice recording, its speech models and full walkthrough", () => {
  const html = renderToStaticMarkup(<ProductDemo />);
  const dialog = html.match(/<dialog.*?<\/dialog>/)?.[0] ?? "";
  expect(dialog).toContain("Hindi · Test run");
  expect(dialog).toContain("No phone call was placed.");
  expect(dialog).toContain("Bulbul speaks and Saaras transcribes.");
  expect(dialog).toContain("Sarvam 105B interprets the replies.");
  expect(dialog).toContain('href="/checkpoint2/"');
  expect(dialog).toContain('src="/checkpoint2/boli.mp4"');
  expect(dialog).toContain('src="/checkpoint2/boli.vtt"');
  expect(dialog).toContain('preload="none"');
  expect(dialog).toContain('aria-label="Close demo"');
  expect(dialog).not.toContain(" open=");
});

test("the captioned village story keeps its own preview and in-page controls", () => {
  const html = renderToStaticMarkup(<HeroFilm />);
  const film = html.split('<section class="film"')[1] ?? "";
  expect(film).toContain('aria-labelledby="film-title"');
  expect(film).toContain('aria-controls="boli-film"');
  expect(film).toContain('class="hero-film" hidden');
  expect(film).toMatch(/class="film-frame".*class="film-poster".*<video id="boli-film"/);
  expect(film).toContain('src="/demo/boli-demo.mp4"');
  expect(film).toMatch(/poster="[^"]+\.webp"/);
  expect(film).toContain('preload="none"');
  expect(film).toMatch(/playsinline/i);
  expect(film).toContain("controls");
  expect(film).toContain('kind="captions"');
  expect(film).toContain('src="/demo/en.vtt"');
});

test("the walkthrough opens on the call, between survey design and review", () => {
  const html = renderToStaticMarkup(<SurveyExample />);
  expect(html.match(/aria-controls="survey-example"/g)).toHaveLength(3);
  expect(html.match(/aria-current="step"/g)).toHaveLength(1);
  expect(html).toContain('aria-current="step" aria-describedby="step-call"');
  expect(html).toContain("Write your questions");
  expect(html).toContain("Review the answers");
});

test("the sample call opens on the farmer’s digital skills request with an English translation", () => {
  const html = renderToStaticMarkup(<SurveyExample />);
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
