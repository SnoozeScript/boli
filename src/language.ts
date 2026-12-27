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

import { type Language, languages, speechLocales } from "./shared";

// Browser locales follow BCP 47. The Sarvam speech and text APIs use od-IN for Odia.
export const languageCode = (l: Language) => (l === "Odia" ? "od-IN" : speechLocales[l]);
export function languageFromCode(code?: string | null) {
  const normalized = code?.trim().toLowerCase().replaceAll("_", "-");
  if (!normalized) return;
  return languages.find((l) =>
    [speechLocales[l], languageCode(l)].some((tag) => {
      const locale = tag.toLowerCase();
      return locale === normalized || locale.split("-")[0] === normalized;
    }),
  );
}

export const languageDetails: Record<
  Language,
  [name: string, yes: string, no: string, acknowledged: string]
> = {
  English: ["English", "Yes", "No", "Acknowledged"],
  Hindi: ["हिन्दी", "हाँ", "नहीं", "समझ गया"],
  Tamil: ["தமிழ்", "ஆம்", "இல்லை", "புரிந்தது"],
  Telugu: ["తెలుగు", "అవును", "కాదు", "అర్థమైంది"],
  Bengali: ["বাংলা", "হ্যাঁ", "না", "বুঝেছি"],
  Marathi: ["मराठी", "हो", "नाही", "समजले"],
  Gujarati: ["ગુજરાતી", "હા", "ના", "સમજાયું"],
  Kannada: ["ಕನ್ನಡ", "ಹೌದು", "ಇಲ್ಲ", "ಅರ್ಥವಾಯಿತು"],
  Malayalam: ["മലയാളം", "അതെ", "ഇല്ല", "മനസ്സിലായി"],
  Punjabi: ["ਪੰਜਾਬੀ", "ਹਾਂ", "ਨਹੀਂ", "ਸਮਝ ਆ ਗਈ"],
  Odia: ["ଓଡ଼ିଆ", "ହଁ", "ନା", "ବୁଝିଲି"],
  Assamese: ["অসমীয়া", "হয়", "নহয়", "বুজিলোঁ"],
  Bodo: ["बड़ो", "नंगौ", "नङा", "बुजिबाय"],
  Dogri: ["डोगरी", "हां", "नेईं", "समझी गेआ"],
  Konkani: ["कोंकणी", "हय", "ना", "समजलें"],
  Kashmiri: ["کٲشُر", "آ", "نہ", "سمجھ آو"],
  Maithili: ["मैथिली", "हँ", "नहि", "बुझलहुँ"],
  Manipuri: ["ꯃꯤꯇꯩꯂꯣꯟ", "ꯍꯣꯌ", "ꯅꯠꯇꯦ", "ꯈꯪꯂꯦ"],
  Nepali: ["नेपाली", "हो", "होइन", "बुझें"],
  Sanskrit: ["संस्कृतम्", "आम्", "न", "अवगतम्"],
  Santali: ["ᱥᱟᱱᱛᱟᱲᱤ", "ᱦᱮᱸ", "ᱵᱟᱝ", "ᱵᱩᱡᱷᱟᱹᱣ ᱮᱱᱟ"],
  Sindhi: ["سنڌي", "ها", "نه", "سمجهي ويس"],
  Urdu: ["اردو", "ہاں", "نہیں", "سمجھ گیا"],
};

export const nativeName = (language: Language) => languageDetails[language][0];
export const direction = (language: Language) =>
  ["Kashmiri", "Sindhi", "Urdu"].includes(language) ? "rtl" : "ltr";

export function fixedOptions(kind: string, language: Language) {
  const [, yes, no, acknowledged] = languageDetails[language];
  if (kind === "yesno") return [yes, no];
  if (kind === "acknowledge") return [acknowledged];
}

// Normalize digits only for structured values. Keep free text and option labels verbatim.
export function decimalDigits(text: string) {
  return text.replace(/[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯٠-٩۰-۹꯰-꯹᱐-᱙]/gu, (digit) =>
    String((digit.charCodeAt(0) & 15) - (digit >= "०" && digit <= "൯" ? 6 : 0)),
  );
}
