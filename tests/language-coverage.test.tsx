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

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { blank, type Field, type Form, formSchema, toDraft } from "../src/builder";
import {
  decimalDigits,
  direction,
  languageCode,
  languageDetails,
  languageFromCode,
  nativeName,
} from "../src/language";
import { sarvamModels } from "../src/server/sarvam-models";
import { translateForm } from "../src/server/translate";
import { pinForm } from "../src/server/turns-engine";
import { callingLanguage, canonicalAnswer } from "../src/server/turns-values";
import {
  bulbulLanguages,
  callingLanguages,
  hasCalling,
  hasVoice,
  languages,
  speechLocales,
  templateLanguages,
} from "../src/shared";
import { interpret, progress, questionText } from "../src/web/builder/conversation";
import { FieldPicker } from "../src/web/builder/Question";
import { Dashboard } from "../src/web/Dashboard";
import {
  LanguagePicker,
  LanguageProvider,
  loadLanguage,
  surveyOptions,
  translate,
} from "../src/web/Language";

const binary: Field = { ...blank("Continue?", "q1"), kind: "yesno", required: true };
const followup: Field = {
  ...blank("How many?", "q2"),
  kind: "integer",
  rules: [{ source: "q1", op: "equals", value: "Yes" }],
};

test("all survey languages round-trip from the browser and Sarvam while calling remains restricted", () => {
  expect(languages).toHaveLength(23);
  expect(templateLanguages).toHaveLength(12);
  expect(bulbulLanguages).toHaveLength(11);
  expect(callingLanguages).toEqual(bulbulLanguages);
  expect(hasCalling("Assamese")).toBe(false);
  expect(languageFromCode("unknown")).toBeUndefined();
  expect(languageFromCode("OD_in")).toBe("Odia");
  expect(languageFromCode("or-IN")).toBe("Odia");
  expect(callingLanguage("od-IN")).toBe("Odia");
  expect(languages.filter((l) => direction(l) === "rtl")).toEqual(["Kashmiri", "Sindhi", "Urdu"]);
  for (const language of languages) {
    const form: Form = { language, title: nativeName(language), fields: [binary, followup] };
    expect(languageFromCode(languageCode(language))).toBe(language);
    expect(languageFromCode(speechLocales[language])).toBe(language);
    expect(callingLanguage(nativeName(language))).toBe(hasCalling(language) ? language : undefined);
    const draft = toDraft(formSchema.parse(form));
    if (hasCalling(language)) expect(pinForm(draft).language).toBe(language);
    else expect(() => pinForm(draft)).toThrow("Unsupported calling language");
    const [, yes, no, ack] = languageDetails[language];
    expect(questionText(binary, language)).toContain(`${yes}, ${no}`);
    for (const [text, canonical] of [
      [yes, "Yes"],
      [no, "No"],
    ] as const) {
      const turn = interpret(form, binary, new Map(), text, {
        action: "skip",
        answer: null,
        reply: "OK",
      });
      expect(turn.answer).toBe(canonical);
      expect(progress(form.fields, [turn]).current?.id).toBe(
        canonical === "Yes" ? "q2" : undefined,
      );
      if (hasCalling(language)) expect(canonicalAnswer(binary, text)).toBe(canonical);
    }
    const field: Field = { ...blank("Read?"), kind: "acknowledge" };
    expect(interpret(form, field, new Map(), ack).answer).toBe("Acknowledged");
  }
});

test("native numerals are converted for structured answers and retained in verbatim text", () => {
  const form: Form = { language: "Urdu", title: "test", fields: [followup] };
  for (const value of [
    "१२",
    "১২",
    "੧੨",
    "૧૨",
    "୧୨",
    "௧௨",
    "౧౨",
    "೧೨",
    "൧൨",
    "١٢",
    "۱۲",
    "꯱꯲",
    "᱑᱒",
  ]) {
    expect(decimalDigits(value)).toBe("12");
    expect(canonicalAnswer(followup, value)).toBe("12");
    expect(interpret(form, followup, new Map(), value).answer).toBe("12");
    expect(interpret(form, blank("Text"), new Map(), value).answer).toBe(value);
  }
});

test("transcription accepts every locale and Bulbul sends only supported language-specific speakers", async () => {
  const signal = new AbortController().signal;
  for (const language of languages) {
    let sent = 0;
    const api = sarvamModels("mock", async (_, init) => {
      if (init?.body instanceof FormData)
        return Response.json({
          transcript: nativeName(language),
          language_code: languageCode(language),
        });
      sent++;
      const body = JSON.parse(String(init?.body));
      expect(body.language_code).toBe(languageCode(language));
      expect(body.pace).toBe(0.9);
      if (language === "English") expect(body.speaker).toBe("simran_en_customer");
      if (language === "Hindi") expect(body.speaker).toBe("ritu_hi_customer_utility");
      expect(body.speaker).toContain(`_${speechLocales[language].split("-")[0]}_`);
      return Response.json({ audios: ["SUQz"] });
    });
    expect((await api.transcribe(new Blob(["test"]), "webm", signal)).detected).toBe(language);
    const clip = api.speak(language, "test", signal);
    if (hasVoice(language)) expect((await clip).bytes.toString()).toBe("ID3");
    else await expect(clip).rejects.toThrow();
    expect(sent).toBe(hasVoice(language) ? 1 : 0);
  }
});

test("every translation target retains canonical branch values", async () => {
  for (const target of languages) {
    const language = target === "English" ? "Odia" : "English";
    const form: Form = { title: "Example", language, fields: [binary, followup] };
    const translated = await translateForm(form, target, async (body) => {
      expect(body).toMatchObject({
        source_language_code: languageCode(language),
        target_language_code: languageCode(target),
        model: hasVoice(target) ? "mayura:v1" : "sarvam-translate:v1",
      });
      return { translated_text: `${target} ${(body as { input: string }).input}` };
    });
    expect(translated.language).toBe(target);
    expect(translated.fields[1]?.rules[0]?.value).toBe("Yes");
  }
});

test("localized controls keep canonical option values and do not translate survey content", async () => {
  const initial = await loadLanguage("Hindi");
  const html = renderToStaticMarkup(
    <LanguageProvider initial={initial}>
      <LanguagePicker />
      <FieldPicker disabled={false} insert={() => {}} />
      <Dashboard
        page="#dashboard"
        busy={false}
        workspace={{
          live: false,
          calls: [],
          surveys: [{ id: "a", title: "Save survey", language: "Urdu", questions: ["Question"] }],
        }}
        refresh={() => {}}
        onUpdate={() => {}}
        request={async () => {
          throw new Error("unexpected");
        }}
      />
    </LanguageProvider>,
  );
  expect(html).toContain("सर्वेक्षण");
  expect(html).toContain('role="combobox"');
  expect(html).toContain('data-value="Hindi"');
  expect(html).not.toContain("<select");
  const choices = surveyOptions((key) => translate(initial.messages, key), "Hindi");
  expect(choices).toHaveLength(22);
  expect(choices.some((option) => option.value === "Hindi")).toBe(false);
  expect(choices.find((option) => option.value === "Urdu")?.label).toContain("اردو");
  expect(html).toContain("Save survey");
  expect(html).toContain(initial.messages["Short answer"] ?? "missing");
  expect(translate(initial.messages, "unlisted")).toBe("unlisted");
  expect(translate(initial.messages, "constructor")).toBe("constructor");
});

test("every interface catalog covers the same controls and preserves survey labels", async () => {
  const reference = (await loadLanguage("Hindi")).messages;
  expect((await loadLanguage("English")).messages).toEqual({});
  for (const language of languages) {
    if (language === "English") continue;
    const { messages } = await loadLanguage(language);
    expect(Object.keys(messages).sort()).toEqual(Object.keys(reference).sort());
    for (const key of [
      "Interface language",
      "Dashboard",
      "Save survey",
      "Survey language",
      "Responses",
      "Place paid call",
      "Generate insights",
    ]) {
      expect(translate(messages, key)).not.toBe(key);
    }
    const untranslated = Object.entries(messages)
      .filter(([key, text]) => !text.trim() || text.includes("<unk>") || text.trim() === key)
      .map(([key]) => key);
    expect(untranslated).toEqual([]);
    const [, yes, no, ack] = languageDetails[language];
    expect([messages.Yes, messages.No, messages.Acknowledged]).toEqual([yes, no, ack]);
  }
});

test("literal interface messages have catalog entries", async () => {
  const { messages } = await loadLanguage("Hindi");
  const missing = new Set<string>();
  const root = new URL("../src/web/", import.meta.url).pathname;
  for await (const path of new Bun.Glob("**/*.{ts,tsx}").scan({ cwd: root, absolute: true })) {
    const source = await Bun.file(path).text();
    for (const match of source.matchAll(/\bt\(\s*"([^"\\]+)"/gu)) {
      const key = match[1]?.trim();
      if (key && !Object.hasOwn(messages, key)) missing.add(key);
    }
  }
  expect([...missing]).toEqual([]);
});

test("survey-language practice commands and other choices map to canonical values", async () => {
  const { messages } = await loadLanguage("Urdu");
  const t = (s: string) => translate(messages, s);
  const item: Field = {
    ...blank("کون سا؟"),
    kind: "multiple",
    options: ["ایک", "دو"],
    other: true,
  };
  const form: Form = { title: "آزمائش", language: "Urdu", fields: [item] };
  const reply = (text: string) => interpret(form, item, new Map(), text, undefined, undefined, t);
  expect(reply(t("Repeat")).reply).toBe(questionText(item, "Urdu"));
  expect(reply(t("Skip")).answer).toBe("");
  expect(reply(`ایک، ${t("Other")}: تین`).answer).toEqual(["ایک", "Other: تین"]);
});
