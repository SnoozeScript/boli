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
