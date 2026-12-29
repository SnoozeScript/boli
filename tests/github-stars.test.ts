// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { createStarCounter } from "../src/server/github-stars";

test("parallel docs visits and subsequent requests share the GitHub count, including zero", async () => {
  let requests = 0;
  const stars = createStarCounter(async () => {
    requests++;
    return Response.json({ stargazers_count: 0 });
  });
  expect(await Promise.all([stars(), stars()])).toEqual([0, 0]);
  expect(await stars()).toBe(0);
  expect(requests).toBe(1);
});

test("unavailable or invalid GitHub counts stay unknown", async () => {
  for (const request of [
    async () => new Response(null, { status: 403 }),
    async () => Response.json({ stargazers_count: -1 }),
    async () => {
      throw new Error("offline");
    },
  ]) {
    expect(await createStarCounter(request)()).toBeNull();
  }
});
