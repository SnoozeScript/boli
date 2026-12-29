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

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { speechLocales } from "../src/shared.ts";

// This creates synthetic accounts and survey responses in a disposable local Boli instance.
const url = "http://127.0.0.1:3338/";
const languages = Object.entries(speechLocales).filter(
  ([l]) => !process.env.ONLY || process.env.ONLY.split(",").includes(l),
);
assert.ok(languages.length, "No matching languages");
const errors = [];
const controls = JSON.parse(
  readFileSync(new URL("../src/web/locales/Hindi.json", import.meta.url), "utf8"),
);
async function run(browser, width, batch) {
  const page = await browser.newPage({
    viewport: { width, height: width === 375 ? 812 : 850 },
    isMobile: width === 375,
    hasTouch: width === 375,
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(15000);
  await page.addLocatorHandler(page.locator(".tour-skip"), async (skip) => skip.click());
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (dialog) => dialog.accept());
  let lang = "Hindi";
  const loc = (s) => page.locator(s).first();
  const click = (s) => (width === 375 ? loc(s).tap() : loc(s).click());
  const choose = async (s, v) => {
    await click(`${s} .dropdown`);
    await click(`[role=option][data-key="${v}"]`);
    await page.locator("[role=listbox]:visible").first().waitFor({ state: "hidden" });
  };
  const ready = (s) => loc(s).waitFor();
  const goto = async (route, s) => {
    await page.goto(new URL(route, url).href);
    await ready(s);
  };
  async function scan(name) {
    const data = await page.evaluate(async () => {
      await document.fonts.ready;
      const english = [];
      for (const el of document.body.querySelectorAll("*")) {
        if (
          !el.checkVisibility({ checkVisibilityCSS: true }) ||
          el.closest("svg,code,script,style,[aria-hidden=true]")
        )
          continue;
        const texts = [
          ...Array.from(el.childNodes)
            .filter((n) => n.nodeType === 3)
            .map((n) => n.textContent),
          ...["placeholder", "aria-label", "title"].map((a) => el.getAttribute(a)),
        ];
        for (const v of texts) if (v && /[A-Za-z]{2,}/.test(v)) english.push(v.trim());
      }
      return {
        overflow: document.documentElement.scrollWidth - innerWidth,
        native: document.querySelectorAll("select").length,
        english: [...new Set(english)],
      };
    });
    const context = `${width} ${lang} ${name}`;
    assert.equal(data.native, 0, `${context} native select`);
    assert.equal(data.overflow, 0, `${context} horizontal overflow`);
    if (lang !== "English") {
      const leaked = data.english.filter((v) => Object.hasOwn(controls, v));
      assert.deepEqual(leaked, [], `${context} untranslated control`);
    }
  }
  const change = async (l, tag) => {
    await choose(".interface-language", l);
    await ready(`html[lang="${tag}"]`);
    assert.equal(
      await loc("html").getAttribute("dir"),
      ["Kashmiri", "Urdu", "Sindhi"].includes(l) ? "rtl" : "ltr",
    );
  };
  await goto("/signin", ".auth");
  await loc(".interface-language .dropdown").focus();
  await page.keyboard.press("Space");
  await ready("[role=listbox]:visible");
  assert.equal(await page.locator("[role=option]:visible").count(), 23);
  await page.keyboard.press("End");
  await ready("[role=option][data-key=Urdu][data-highlighted]");
  await page.keyboard.press("Enter");
  await ready('html[lang="ur-IN"]');
  await change("Hindi", "hi-IN");
  await scan("signin");
  await goto("/", ".home");
  await click(".question-language .dropdown");
  await ready("[role=option][data-key=Hindi]");
  assert.equal(await page.locator("[role=option]:visible").count(), 11);
  await click("[role=option][data-key=Hindi]");
  await loc(".start-survey textarea").fill("आप कैसे हैं?");
  await click(".start-survey .cta");
  await ready("input[name=name]");
  await scan("signup");
  await loc("input[name=name]").fill("नमस्ते");
  await loc("input[name=email]").fill(`${crypto.randomUUID()}@example.test`);
  await loc("input[name=password]").fill(crypto.randomUUID());
  await click("form button[type=submit]");
  await ready(".survey-meta .dropdown");
  assert.equal(await loc(".survey-meta .dropdown").getAttribute("data-value"), "Hindi");
  await ready(".field-card");
  assert.equal(await loc(".field-card textarea").inputValue(), "");
  await ready(".assistant-dock[open] .sa-user");
  assert.equal(await loc(".assistant-dock .sa-user").textContent(), "आप कैसे हैं?");
  await goto("/dashboard", ".survey-starter");
  if (width === 375) await click("button.mobile.icon:visible");
  await click(".account-trigger:visible");
  await ready(".account-menu:popover-open");
  await choose(".account-menu:popover-open .interface-language", "Urdu");
  await ready("html[dir=rtl]");
  await page.reload();
  await ready(".survey-starter");
  for (const [language, tag] of batch) {
    lang = language;
    const dict =
      lang === "English"
        ? {}
        : JSON.parse(
            readFileSync(new URL(`../src/web/locales/${lang}.json`, import.meta.url), "utf8"),
          );
    const title = `${dict.Survey || "Survey"} ${Date.now()}`;
    const text = dict["How was your visit?"] || "How was your visit?";
    const yes = dict.Yes || "Yes";
    try {
      await goto("/", ".home");
      await change(language, tag);
      await scan("home");
      await goto("/dashboard", ".survey-starter");
      await choose(".survey-starter", lang);
      await loc(".survey-starter input").fill(title);
      await loc(".survey-starter textarea").fill(text);
      await scan("dashboard");
      await click(".starter-actions .cta");
      await ready(".studio .survey-title");
      assert.equal(await loc(".survey-meta .dropdown").getAttribute("data-value"), lang);
      await choose(".field-card .kind-control", "yesno");
      await click(".question-settings summary");
      await scan("editor");
      await click(".mode-switch button:last-of-type");
      await ready(".flow-map .flow-step");
      await scan("flow");
      await click(".mode-switch button:first-of-type");
      await ready(".field-card");
      await click(".builder-tools .cta");
      await page.waitForURL(/\/studio\/[\w-]+$/);
      await page.reload();
      await ready(".studio .survey-title");
      await ready(`html[lang="${tag}"]`);
      assert.equal(await loc(".survey-meta .dropdown").getAttribute("data-value"), lang);
      assert.equal(await loc(".survey-title").inputValue(), title);
      assert.equal(
        await loc(".field-card .kind-control .dropdown").getAttribute("data-value"),
        "yesno",
      );
      if (!(await loc(".text-test").isVisible())) await click(".try-agent");
      await ready(".text-test");
      await scan("practice");
      await click(".inspector .panel-tabs button:nth-of-type(2)");
      await ready(".logic-editor");
      await scan("logic");
      await click(".inspector .panel-tabs button:nth-of-type(3)");
      await scan("tools");
      if (language === languages[0][0]) {
        await click(".inspector .model-tools button:nth-child(2)");
        await ready(".builder-dialog[open] .dropdown");
        await click(".builder-dialog[open] .dropdown");
        await ready(".builder-dialog[open] [role=listbox]");
        await page.keyboard.press("Escape");
        await ready(".builder-dialog[open]");
        await click(".builder-dialog[open] .row .icon");
      }
      await click(".inspector .panel-tabs button:first-of-type");
      await click(".text-test");
      await ready(".agent-composer input");
      assert.ok((await loc(".agent-log").innerText()).includes(yes));
      await loc(".agent-composer input").fill(yes);
      await click(".agent-composer button[type=submit]");
      await ready(".demo-result .cta");
      await scan("review");
      await click(".demo-result .cta");
      await click(".demo-result a");
      await ready(".response-row");
      const row = page.locator(".response-row").filter({ hasText: title }).first();
      await row.click();
      assert.equal((await loc(".response-detail dd").innerText()).trim(), yes);
      await scan("responses");
      for (const [route, s] of [
        ["surveys", ".survey-list"],
        ["calls", ".dashboard"],
        ["account", ".account"],
        ["models", ".model-setup"],
      ]) {
        await goto(`/${route}`, s);
        await scan(route);
      }
      if ((await loc(".assistant-trigger").getAttribute("aria-expanded")) !== "true")
        await click(".assistant-trigger");
      await ready(".survey-assistant");
      await scan("assistant");
      for (const path of ["demo", "checkpoint2"]) {
        await goto(`${path}/`, `html[lang="${tag}"]`);
        await scan(path);
      }
      console.log("PASS", width, lang);
    } catch (error) {
      console.error(
        errors,
        await page
          .locator("body")
          .innerText({ timeout: 1500 })
          .then((body) => body.slice(-340))
          .catch(() => "Page closed"),
      );
      throw new Error(`Failed at ${width}px in ${lang}, ${page.url()}`, { cause: error });
    }
  }
  await page.close();
}

// Recycle Chrome periodically to release decoded demo video and font resources.
for (let offset = 0; offset < languages.length; offset += 4) {
  const batch = languages.slice(offset, offset + 4);
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--disable-background-networking", "--disable-gpu"],
  });
  try {
    await Promise.all([run(browser, 375, batch), run(browser, 1366, batch)]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
