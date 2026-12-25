import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Footer, Home } from "../src/web/pages";

test("visitors see an illustrative campaign and a single route to create a survey", () => {
  const html = renderToStaticMarkup(<Home signedIn={false} />);
  expect(html).toContain("the language people speak at home");
  expect(html).toContain("Illustrative data");
  expect(html).toContain("Recent responses");
  expect(html).toContain('href="#signup"');
  expect(html).not.toMatch(/practice|#demo|#studio|\d+ languages/i);
});

test("signed-in users return to their workspace from the homepage", () => {
  const html = renderToStaticMarkup(<Home signedIn />);
  expect(html).toContain('href="#dashboard"');
  expect(html).not.toContain("#signup");
});

test("the shared footer links home, to Sarvam and to the public project", () => {
  const html = renderToStaticMarkup(<Footer />);
  expect(html).toContain('href="#home"');
  expect(html).toContain('href="https://docs.sarvam.ai/voice-agents/overview"');
  expect(html).toContain('href="https://github.com/SnoozeScript/boli"');
});
