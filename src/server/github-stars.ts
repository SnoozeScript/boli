// SPDX-License-Identifier: AGPL-3.0-or-later

// Share one public GitHub request across simultaneous docs visits.
export function createStarCounter(
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  let count: number | null = null;
  let nextRefresh = 0;
  let pending: Promise<number | null> | undefined;

  async function refresh() {
    try {
      const response = await request("https://api.github.com/repos/SnoozeScript/boli", {
        headers: { "User-Agent": "Boli-Docs" },
        signal: AbortSignal.timeout(7000),
      });
      if (response.ok) {
        const data = (await response.json()) as { stargazers_count?: number };
        const stars = data.stargazers_count;
        if (typeof stars === "number" && Number.isSafeInteger(stars) && stars >= 0) count = stars;
      }
    } catch {
      // Keep the last known count if GitHub is unavailable.
    }
    nextRefresh = Date.now() + (count === null ? 60_000 : 300_000);
    return count;
  }

  return () => {
    if (Date.now() < nextRefresh) return Promise.resolve(count);
    pending ??= refresh().finally(() => {
      pending = undefined;
    });
    return pending;
  };
}

export const githubStars = createStarCounter();
