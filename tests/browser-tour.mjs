// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

// Run against the Vite dev server. All API responses are simulated.

const survey = {
  id: "example",
  title: "Workshop",
  questions: ["Did you attend?"],
  language: "English",
  createdAt: new Date().toISOString(),
};
const agent = { binding: "example", phone: "+919999999999", version: 1 };
for (const width of [375, 1000, 1200]) {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width, height: 720 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(12000);
    const errors = [];
    let live = true;
    const writes = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.log(e.message);
    });
    await page.route("**/api/**", (route) => {
      const url = route.request().url();
      if (route.request().method() !== "GET") writes.push(url);
      return route.fulfill({
        json: url.includes("get-session")
          ? {
              user: { id: "test", email: "tour@example.test", name: "Test" },
              session: { id: "test" },
            }
          : url.endsWith("/workspace/campaigns")
            ? []
            : url.includes("campaigns")
              ? { agent, campaigns: [] }
              : { surveys: [survey], calls: [], live, liveAgent: live ? agent : undefined },
      });
    });
    const goto = (path) =>
      page.goto(new URL(path, process.env.BOLI_URL ?? "http://127.0.0.1:5173").href);
    const bubble = page.locator(".tour-bubble");
    const click = (name) => bubble.getByRole("button", { name, exact: true }).click();
    async function finish(expected) {
      await bubble.waitFor();
      const titles = [];
      for (let i = 0; i < 40; i++) {
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        const title = await bubble.locator("h2").innerText();
        titles.push(title);
        const box = await bubble.boundingBox();
        const target = await page.locator("[data-touring]").boundingBox();
        const diagnostic = JSON.stringify({ width, title, box, target });
        assert(await bubble.locator(".tour-arrow").isVisible());
        assert(
          box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1 && box.y + box.height <= 721,
          diagnostic,
        );
        assert(
          box.x >= target.x + target.width ||
            box.x + box.width <= target.x ||
            box.y >= target.y + target.height ||
            box.y + box.height <= target.y,
          diagnostic,
        );
        if (await bubble.getByText("Done", { exact: true }).count()) {
          await click("Done");
          break;
        }
        await click("Next");
      }
      console.log(width, titles.join(", "));
      for (const title of expected) assert(titles.includes(title), title);
      await bubble.waitFor({ state: "hidden" });
    }
    await goto("/dashboard");
    await click("Skip");
    await page.reload();
    await page.locator(".dashboard").waitFor();
    if (width === 375) await page.locator(".app-bar .mobile").click();
    if (width === 1000) await page.locator(".app-bar .desktop").click();
    await page.locator(".rail .tour-trigger:visible").click();
    await click("Next");
    await click("Back");
    await finish([
      "Dashboard",
      "Open builder",
      "Voice Agents",
      "Call history",
      "Responses",
      "Account",
    ]);
    await goto("/studio");
    await finish(["Survey name", "Fields", "Flow", "Save survey", "Try the agent", "Tools"]);
    assert.equal(await page.locator(".survey-title").inputValue(), "");
    await page.locator(".survey-meta .tour-trigger").click();
    await bubble.waitFor();
    await page.keyboard.press("Escape");
    await bubble.waitFor({ state: "hidden" });
    if (width <= 1020) await page.locator(".builder-id button").first().click();
    await page.locator(".field-sidebar .tour-trigger").click();
    await finish(["Fields", "Find a field", "Group questions"]);
    if (width <= 1020) await page.locator(".field-sidebar .close-panel").click();
    await page.locator(".mode-switch button").last().click();
    await finish(["Flow", "Question", "Logic", "Editor"]);
    await page.locator(".mode-switch button").first().click();
    await page.locator(".try-agent").click();
    for (const [index, expected] of [
      ["1", ["Test", "Test with text"]],
      ["2", ["Logic", "After this question", "Validate answer"]],
      ["3", ["Tools", "Participation", "Agent setup"]],
    ]) {
      await page.locator(`.inspector .panel-tabs button:nth-of-type(${index})`).click();
      await page.locator(".inspector .tour-trigger").click();
      await finish(expected);
    }
    await goto("/calls");
    await page.locator(".toolbar-slot button").click();
    await finish([
      "Campaign name",
      "Upload Excel or CSV",
      "Phone numbers",
      "Date",
      "Start",
      "Time zone",
      "Retries",
      "Review calls",
    ]);
    await page.locator("#campaign-numbers").fill("+919876543210\n+919876543211");
    await page.locator("input[type=date]").fill("2099-01-01");
    await page.locator("input[type=time]").fill("12:00");
    await page.locator(".schedule .cta").click();
    await finish(["Review calls", "Phone numbers", "Consent", "Schedule paid calls"]);
    assert.equal(await page.locator("[name=consent]").isChecked(), false);
    await goto("/surveys");
    await page.locator(".survey-action button[aria-haspopup]:not(.survey-delete)").first().click();
    await finish(["Direct call", "Phone number", "Consent", "Call"]);
    assert.equal(await page.locator(".call-consent input").isChecked(), false);
    live = false;
    await goto("/calls");
    await page.locator(".toolbar-slot button").click();
    await page.locator(".builder-dialog .tour-trigger").click();
    await finish(["Agent setup", "Phone numbers", "Review calls"]);
    assert.equal(await page.locator(".retry-options").count(), 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
    assert.equal(await page.locator("[data-touring]").count(), 0);
    await page.close();
  } finally {
    await browser.close();
  }
}
