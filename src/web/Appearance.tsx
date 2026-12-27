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

import { Monitor, Moon, Sun } from "lucide-react";
import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from "react";
import { useTranslation } from "./Language";

const choices = [
  ["system", "System", Monitor],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
] as const;
type Theme = (typeof choices)[number][0];
const preference = "boli.appearance";
const Appearance = createContext<{ theme: Theme; choose: (theme: Theme) => void } | null>(null);

function initialTheme(): Theme {
  try {
    const value = localStorage.getItem(preference);
    if (value === "light" || value === "dark") return value;
  } catch {
    // Storage can be unavailable in a private browsing context.
  }
  return "system";
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(initialTheme);
  useLayoutEffect(() => {
    document.documentElement.dataset.appearance = theme;
    return () => {
      delete document.documentElement.dataset.appearance;
    };
  }, [theme]);

  function choose(next: Theme) {
    setTheme(next);
    try {
      localStorage.setItem(preference, next);
    } catch {
      // The in-memory choice still applies until the tab closes.
    }
  }
  return <Appearance.Provider value={{ theme, choose }}>{children}</Appearance.Provider>;
}

export function ThemePicker() {
  const t = useTranslation();

  const appearance = useContext(Appearance);
  const [slide, setSlide] = useState(false);
  if (!appearance) return null;
  return (
    <fieldset className="theme-picker" aria-label={t("Appearance")} data-slide={slide}>
      {choices.map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          title={t(label)}
          aria-label={t(label)}
          aria-pressed={appearance.theme === value}
          onClick={(event) => {
            setSlide(event.detail > 0);
            appearance.choose(value);
          }}
        >
          <Icon aria-hidden="true" />
          <span>{t(label)}</span>
        </button>
      ))}
    </fieldset>
  );
}
