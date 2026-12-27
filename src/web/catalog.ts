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
