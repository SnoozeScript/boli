import { direction } from "../language";
import { type Language, languages, speechLocales } from "../shared";

type Messages = Record<string, string>;
export const preference = "boli.interfaceLanguage";
export const original = { language: "English" as Language, messages: {} as Messages };
export async function loadLanguage(language: Language) {
  if (language === "English") return original;
  const messages: Messages = (await import(`./locales/${language}.json`)).default;
  return { language, messages };
}

// Only look up interface copy. Survey content, answer values and API identifiers stay untouched.
export function translate(messages: Messages, text: string) {
  const key = text.trim();
  return Object.hasOwn(messages, key) ? text.replace(key, () => messages[key] ?? key) : text;
}

export function preferredLanguage(fallback: Language = "English") {
  try {
    const stored = localStorage.getItem(preference);
    return languages.find((language) => language === stored) ?? fallback;
  } catch {
    return fallback;
  }
}

export function applyLanguage(language: Language) {
  document.documentElement.lang = speechLocales[language];
  document.documentElement.dir = direction(language);
}

export function localizeCaptions(track: HTMLTrackElement, t: (key: string) => string) {
  for (const cue of Array.from(track.track.cues ?? [])) {
    if (cue instanceof VTTCue) cue.text = cue.text.split("\n").map(t).join("\n");
  }
}
