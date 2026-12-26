import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { example } from "../src/web/example";
import { Footer, Header, Home } from "../src/web/pages";

test("the public navbar only links home and to signup", () => {
  const html = renderToStaticMarkup(<Header home logout={() => {}} />);
  expect(html.match(/<a /g)).toHaveLength(2);
  expect(html).toContain('href="#home"');
  expect(html).toContain('href="#signup"');
  expect(html).toContain("Get started");
});

test("the hero has multilingual greetings and a single survey action", () => {
  const html = renderToStaticMarkup(<Home signedIn={false} />);
  expect(html).toContain("the language people speak at home");
  for (const greeting of ["नमस्कार", "नमस्ते", "ನಮಸ್ಕಾರ", "নমস্কার"]) {
    expect(html).toContain(greeting);
  }
  expect(html.match(/<a /g)).toHaveLength(1);
  expect(html).not.toContain("GitHub");
  expect(html).toContain('href="#signup"');
  expect(html).not.toMatch(/practice|#demo|#studio|\d+ languages/i);
});

test("the sample call opens on the workshop suggestion with its English translation", () => {
  const html = renderToStaticMarkup(<Home signedIn={false} />);
  const hindi = example("Hindi");
  expect(html).toContain(hindi.title);
  for (const question of [...hindi.questions, ...example("English").questions]) {
    expect(html).toContain(question);
  }
  expect(html).toContain('aria-label="Question 3" aria-pressed="true"');
  expect(html).toContain("गाँव में दोपहर को क्लास हो तो आ सकती हूँ।");
  expect(html).toContain("I could come to an afternoon class in the village.");
  expect(html).toContain("अपने अचार का सही दाम तय करना।");
  expect(html).toContain("How to set the right price for my pickles.");
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  for (const language of ["Hindi", "Bengali", "Kannada", "Marathi"]) {
    expect(html).toContain(language);
  }
});

test("signed-in users return to their workspace from the homepage", () => {
  const html = renderToStaticMarkup(
    <>
      <Header home user="Sam" logout={() => {}} />
      <Home signedIn />
    </>,
  );
  expect(html.match(/href="#dashboard"/g)).toHaveLength(2);
  expect(html).not.toContain("#signup");
  expect(html).not.toContain("Sign out");
});

test("the workspace links to the dashboard, account settings and sign-out control", () => {
  const html = renderToStaticMarkup(<Header home={false} user="Sam" logout={() => {}} />);
  expect(html).toContain('href="#dashboard"');
  expect(html).toContain('href="#account"');
  expect(html).toContain("Sign out");
});

test("the shared footer links home, credits Sarvam and includes project resources", () => {
  const html = renderToStaticMarkup(<Footer />);
  expect(html).toContain('href="#home"');
  expect(html).toContain('href="https://docs.sarvam.ai/voice-agents/overview"');
  expect(html).toContain('href="https://github.com/SnoozeScript/boli"');
  expect(html).toContain('href="https://github.com/SnoozeScript/boli/blob/main/SETUP.md"');
  expect(html).toContain('href="https://github.com/SnoozeScript/boli/blob/main/LICENSE"');
  expect(html).toContain("Back to top");
});
