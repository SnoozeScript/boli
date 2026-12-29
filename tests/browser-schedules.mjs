// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

// Run against Vite. Campaigns and provider status checks are entirely simulated.
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const width of [375, 1200]) {
    const page = await browser.newPage({
      viewport: { width, height: 830 },
      timezoneId: "Asia/Kolkata",
    });
    page.setDefaultTimeout(5000);
    const surveys = ["Workshop feedback", "Water access"].map((title) => ({
      id: crypto.randomUUID(),
      title,
      questions: ["Are you available?"],
      language: "English",
    }));
    const campaigns = Array.from({ length: 4 }, (_, i) => ({
      id: crypto.randomUUID(),
      surveyId: surveys[i % 2].id,
      name: `Follow-up ${i + 1}`,
      surveyLanguage: "English",
      status: ["scheduled · Import completed", "queued", "unknown", "ended"][i],
      start: "2099-05-10T04:30:00Z",
      end: "2099-05-10T04:45:00Z",
      recipients: 5,
      attempts: 0,
      connected: 0,
      responses: 0,
    }));
    const writes = [];
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/**", (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (req.method() === "POST") {
        writes.push([url.pathname, req.postDataJSON()]);
        Object.assign(campaigns[0], {
          status: "active · Import completed",
          attempts: 3,
          connected: 2,
          responses: 1,
        });
        return route.fulfill({ json: { status: "active" } });
      }
      return route.fulfill({
        json: url.pathname.endsWith("get-session")
          ? {
              user: { id: "test", email: "tour@example.test", name: "Test" },
              session: { id: "test" },
            }
          : url.pathname.endsWith("/campaigns")
            ? campaigns
            : { surveys, calls: [], live: true },
      });
    });
    await page.goto(new URL("/calls", process.env.BOLI_URL ?? "http://127.0.0.1:5173").href);
    await page.locator(".tour-skip").click();
    const list = page.locator(".schedules");
    await list.getByText("Queued", { exact: true }).waitFor();
    assert.equal(await list.locator("article").count(), 3);
    assert.equal(await list.getByText("Delivery uncertain").count(), 1);
    const first = list.locator("article").first();
    assert.match(await first.innerText(), /Scheduled · Import completed/);
    assert.match(await first.locator("time").innerText(), /10:00/);
    assert.deepEqual(writes, []);
    await first.getByText("Check status").click();
    await first.getByText("Active · Import completed").waitFor();
    assert.deepEqual(writes, [
      [`/api/workspace/surveys/${surveys[0].id}/campaigns`, { check: campaigns[0].id }],
    ]);
    assert.equal(
      await first.getByText("1 response").getAttribute("href"),
      `/responses/campaign/${campaigns[0].id}`,
    );
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await list.getByText("View all", { exact: false }).click();
    assert.equal(await list.locator("article").count(), 4);
    await list.locator(".dropdown").click();
    await page.getByRole("option", { name: /Water access/ }).click();
    assert.equal(await list.locator("article").count(), 2);
    assert.deepEqual(errors, []);
    await page.close();
    console.log("Scheduled calls passed", width);
  }
} finally {
  await browser.close();
}
