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

import type { Context } from "hono";
import { stream } from "hono/streaming";

// Long model requests can outlast an idle HTTP connection. Only opted-in clients
// receive a streaming 200. Leading whitespace keeps the result valid JSON,
// and no partial model output is sent before validation finishes.
export function modelResponse(
  c: Context,
  run: (
    signal: AbortSignal,
    report?: (event: { tool: string } | { progress: number }) => void,
  ) => Promise<Response>,
) {
  const protocol = c.req.header("X-Boli-Stream");
  const activity = protocol === "activity";
  if (!activity && protocol !== "1") return run(c.req.raw.signal);
  c.header("Content-Type", activity ? "application/x-ndjson" : "application/json; charset=utf-8");
  c.header("Cache-Control", "no-store, no-transform");
  c.header("X-Accel-Buffering", "no");
  return stream(c, async (output) => {
    const stop = new AbortController();
    output.onAbort(() => stop.abort());
    const signal = AbortSignal.any([c.req.raw.signal, stop.signal]);
    void output.write("\n");
    if (signal.aborted) return;
    const timer = setInterval(() => {
      if (!signal.aborted) void output.write("\n");
    }, 4000);
    try {
      const result = await run(
        signal,
        activity
          ? (event) => {
              if (!signal.aborted) void output.write(`${JSON.stringify(event)}\n`);
            }
          : undefined,
      );
      if (!signal.aborted)
        await output.write(
          activity ? `${JSON.stringify({ result: await result.json() })}\n` : await result.text(),
        );
    } finally {
      clearInterval(timer);
    }
  });
}
