import { expect, test } from "bun:test";
import { createApp, demoVideo } from "../src/server/app";
import type { Database } from "../src/server/db";

const clip = new Blob(["0123456789"]);
function play(range?: string, method = "GET") {
  const headers = range ? { Range: range } : undefined;
  return demoVideo(
    new Request("https://example.org/demo/boli-demo.mp4", { method, headers }),
    clip,
  );
}

test("public recordings use directory URLs and only serve known assets", async () => {
  const app = createApp({} as Database);
  for (const page of ["demo", "checkpoint2"]) {
    const redirect = await app.request(`/${page}`);
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get("Location")).toBe(`/${page}/`);
    expect((await app.request(`/${page}/other.mp4`)).status).toBe(404);
  }
});

test("video plays inline and HEAD describes the full file", async () => {
  const full = play();
  expect(full.status).toBe(200);
  expect(full.headers.get("Content-Type")).toBe("video/mp4");
  expect(full.headers.get("Content-Disposition")).toBe("inline");
  expect(full.headers.get("Accept-Ranges")).toBe("bytes");
  expect(await full.text()).toBe("0123456789");
  const head = play("bytes=0-1", "HEAD");
  expect(head.status).toBe(200);
  expect(head.headers.get("Content-Length")).toBe("10");
  expect(head.body).toBeNull();
});

test("the player can probe and seek without downloading the whole file", async () => {
  for (const [range, contentRange, body] of [
    ["bytes=0-1", "bytes 0-1/10", "01"],
    ["bytes=3-5", "bytes 3-5/10", "345"],
    ["bytes=8-", "bytes 8-9/10", "89"],
    ["bytes=-3", "bytes 7-9/10", "789"],
    ["bytes=9-50", "bytes 9-9/10", "9"],
  ] as const) {
    const response = play(range);
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe(contentRange);
    expect(response.headers.get("Content-Length")).toBe(String(body.length));
    expect(await response.text()).toBe(body);
  }
  for (const range of ["bytes=10-", "bytes=9-2", "bytes=-0"]) {
    const response = play(range);
    expect(response.status).toBe(416);
    expect(response.headers.get("Content-Range")).toBe("bytes */10");
    expect(response.body).toBeNull();
  }
});
