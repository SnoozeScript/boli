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

// Run with bun tests/browser-assistant.mjs using a local Chrome installation.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const build = await Bun.build({
  entrypoints: ["tests/fixtures/assistant.tsx"],
  target: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
});
if (!build.success) throw new AggregateError(build.logs);
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const mode of ["auto", "draft"]) {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", console.error);
    await page.route("http://localhost/**", (route) =>
      route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
    );
    await page.goto(`http://localhost/#${mode}`);
    for (const file of build.outputs) {
      if (file.path.endsWith(".css")) await page.addStyleTag({ content: await file.text() });
      if (file.kind === "entry-point" && file.path.endsWith(".js"))
        await page.addScriptTag({ content: await file.text(), type: "module" });
    }
    const button = (name) => page.getByRole("button", { name, exact: true });
    const send = async (prompt) => {
      const input = page.locator("textarea");
      await input.fill(prompt);
      await input.press("Enter");
      await page.locator(".sa-user").filter({ hasText: prompt }).first().waitFor();
      await page.locator(".sa-pending").waitFor({ state: "hidden" });
    };
    if (mode === "auto") {
      await page.locator(".sa-picker").click();
      await page.getByText("Data access").click();
      await page.getByLabel("Include individual answers").check();
      await page.keyboard.press("Escape");
    }
    await send("Original");
    if (mode === "auto") {
      assert.equal(await page.locator("#root").getAttribute("data-sharing"), "true");
      await button("Stop sharing individual answers").click();
      await send("Explain");
      assert.equal(await page.locator("#root").getAttribute("data-sharing"), "false");
    }
    await send("Revision one");
    await send("Revision two");
    const prompts = [
      "Original",
      ...(mode === "auto" ? ["Explain"] : []),
      "Revision one",
      "Revision two",
    ];
    const transcript = () => page.locator(".sa-user").allTextContents();
    assert.deepEqual(await transcript(), prompts);
    await button("Discard").click();
    assert.deepEqual(await transcript(), prompts);
    await send("Final");
    await button("Apply draft").click();
    assert.equal(await page.title(), "Final");
    assert.deepEqual(await transcript(), [...prompts, "Final"]);
    await page.close();
    console.log(mode, "passed");
  }
} finally {
  await browser.close();
}
