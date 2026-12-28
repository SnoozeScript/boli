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

import { DirectionProvider } from "@base-ui/react/direction-provider";
import { Languages } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { direction, nativeName } from "../language";
import { hasCalling, type Language, languages, speechLocales } from "../shared";
import { ActionTip } from "./ActionTip";
import {
  applyLanguage,
  loadLanguage,
  original,
  preference,
  preferredLanguage,
  translate,
} from "./catalog";
import { Dropdown } from "./Dropdown";

export { loadLanguage, translate } from "./catalog";

const Locale = createContext({
  ...original,
  choose: (_language: Language) => {},
});

export function useInterfaceLanguage() {
  return useContext(Locale).language;
}

export function useInterfaceLocale() {
  return speechLocales[useInterfaceLanguage()];
}

export function useSurveyTranslation(language: Language) {
  const [locale, setLocale] = useState(original);
  useEffect(() => {
    let stale = false;
    loadLanguage(language).then(
      (next) => {
        if (!stale) setLocale(next);
      },
      () => {
        if (!stale) setLocale(original);
      },
    );
    return () => {
      stale = true;
    };
  }, [language]);
  return (text: string) => (locale.language === language ? translate(locale.messages, text) : text);
}

export function useTranslation() {
  const { messages } = useContext(Locale);
  return useCallback((text: string) => translate(messages, text), [messages]);
}

export function LanguageProvider({
  children,
  initial = original,
}: {
  children: ReactNode;
  initial?: typeof original;
}) {
  const [locale, setLocale] = useState(initial);
  const [selection, choose] = useState(() => preferredLanguage(initial.language));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (selection === locale.language) return;
    let cancelled = false;
    setFailed(false);
    loadLanguage(selection).then(
      (next) => {
        if (cancelled) return;
        setLocale(next);
        try {
          localStorage.setItem(preference, selection);
        } catch {
          /* Session only. */
        }
      },
      () => {
        if (!cancelled) {
          choose(locale.language);
          setFailed(true);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [selection, locale.language]);
  useLayoutEffect(() => {
    applyLanguage(locale.language);
    document.title = `Boli · ${translate(locale.messages, "Voice surveys")}`;
  }, [locale]);
  // The browser's default validation bubbles follow the device language.
  useEffect(() => {
    if (locale.language === "English") return;
    function validate(event: Event) {
      const field = event.target;
      if (
        !(
          field instanceof HTMLInputElement ||
          field instanceof HTMLSelectElement ||
          field instanceof HTMLTextAreaElement
        )
      )
        return;
      const reason = field.validity;
      const key = reason.valueMissing
        ? "Please fill out this field."
        : reason.typeMismatch && field.type === "email"
          ? "Enter a valid email address."
          : reason.tooShort && field.type === "password"
            ? "At least 10 characters"
            : "Please enter a valid value.";
      if (!reason.customError) {
        field.setCustomValidity(translate(locale.messages, key));
        // The browser reads the message synchronously during interactive validation.
        setTimeout(() => field.setCustomValidity(""), 0);
      }
    }
    document.addEventListener("invalid", validate, true);
    return () => document.removeEventListener("invalid", validate, true);
  }, [locale]);
  return (
    <Locale.Provider value={{ ...locale, choose }}>
      {failed && (
        <p role="alert">
          {translate(locale.messages, "Could not load this language. Please try again.")}
        </p>
      )}
      <DirectionProvider direction={direction(locale.language)}>{children}</DirectionProvider>
    </Locale.Provider>
  );
}

export function languageLabel(l: Language, t: (text: string) => string) {
  const native = nativeName(l);
  const localized = t(l);
  return native === localized ? native : `${native} · ${localized}`;
}

export function LanguagePicker({ iconOnly = false }: { iconOnly?: boolean }) {
  const { language, choose } = useContext(Locale);
  const t = useTranslation();
  const label = t("Interface language");
  const picker = (
    <label className="interface-language" title={iconOnly ? undefined : label}>
      <Languages aria-hidden="true" />
      {!iconOnly && <bdi>{nativeName(language)}</bdi>}
      <Dropdown
        aria-label={label}
        value={language}
        onValueChange={(selectedValue) => choose(selectedValue as Language)}
        options={languages.map((l) => ({ value: l, label: languageLabel(l, t) }))}
      />
    </label>
  );
  return iconOnly ? <ActionTip label={label}>{picker}</ActionTip> : picker;
}

export function surveyOptions(t: (text: string) => string, exclude?: Language) {
  function group(label: string, supported: (l: Language) => boolean) {
    return languages
      .filter((l) => l !== exclude && supported(l))
      .map((l) => ({ value: l, label: languageLabel(l, t), group: label }));
  }
  return [
    ...group(t("Calls and audio"), hasCalling),
    ...group(t("Translation and transcription"), (l) => !hasCalling(l)),
  ];
}
