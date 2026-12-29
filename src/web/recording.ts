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

import "./fonts";
import { nativeName } from "../language";
import { speechLocales } from "../shared";
import {
  applyLanguage,
  loadLanguage,
  localizeCaptions,
  preferredLanguage,
  translate,
} from "./catalog";

// These two static pages contain authored examples only. Never scan the React workspace or survey data.
async function localizeRecording() {
  const language = preferredLanguage();
  if (language === "English") return applyLanguage(language);
  const locale = await loadLanguage(language).catch(() => null);
  if (!locale) return;
  const t = (text: string) => translate(locale.messages, text);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue && !node.parentElement?.closest("code,script,svg,[lang=hi]"))
      node.nodeValue = t(node.nodeValue);
  }
  for (const attr of ["alt", "aria-label", "content"]) {
    for (const element of document.querySelectorAll(
      attr === "content" ? 'meta[name="description"]' : `[${attr}]`,
    )) {
      const value = element.getAttribute(attr);
      if (value) element.setAttribute(attr, t(value));
    }
  }
  document.title = t(document.title);
  const track = document.querySelector<HTMLTrackElement>('track[srclang="en"]');
  if (track && !track.hasAttribute("data-fixed-language")) {
    track.srclang = speechLocales[language];
    track.label = nativeName(language);
    if (track.readyState === track.LOADED) localizeCaptions(track, t);
    else track.addEventListener("load", () => localizeCaptions(track, t), { once: true });
  }
  document.dispatchEvent(new CustomEvent("boli:recordingLanguage", { detail: t }));
  applyLanguage(language);
}
void localizeRecording();
