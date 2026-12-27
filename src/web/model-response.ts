export async function readModelResponse(
  response: Response,
  onActivity?: (event: { tool?: unknown; progress?: unknown }) => void,
) {
  if (!response.headers.get("Content-Type")?.includes("application/x-ndjson"))
    return response.json();
  if (!response.body) return null;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return null;
      const lines = (buffer + value).split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.result) return event.result;
        onActivity?.(event);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
