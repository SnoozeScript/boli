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
