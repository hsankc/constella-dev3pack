import { createContext, useContext, useEffect, useMemo, useState } from "react";

export type Language = "tr" | "en";
export type Theme = "light" | "dark";

interface UiPreferences {
  language: Language;
  setLanguage: (language: Language) => void;
  setTheme: (theme: Theme) => void;
  theme: Theme;
  toggleLanguage: () => void;
  toggleTheme: () => void;
}

const UiPreferencesContext = createContext<UiPreferences | null>(null);

function readStoredPreference<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const stored = window.localStorage.getItem(key);
  return allowed.includes(stored as T) ? (stored as T) : fallback;
}

export function UiPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguage] = useState<Language>(() =>
    readStoredPreference("constella-language", ["tr", "en"] as const, "tr")
  );
  const [theme, setTheme] = useState<Theme>(() =>
    readStoredPreference("constella-theme", ["light", "dark"] as const, "light")
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("constella-theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    window.localStorage.setItem("constella-language", language);
  }, [language]);

  const value = useMemo<UiPreferences>(
    () => ({
      language,
      setLanguage,
      setTheme,
      theme,
      toggleLanguage: () => setLanguage((current) => (current === "tr" ? "en" : "tr")),
      toggleTheme: () => setTheme((current) => (current === "light" ? "dark" : "light")),
    }),
    [language, theme]
  );

  return <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>;
}

export function useUiPreferences() {
  const context = useContext(UiPreferencesContext);
  if (!context) throw new Error("useUiPreferences must be used inside UiPreferencesProvider");
  return context;
}

export function pick(language: Language, tr: string, en: string) {
  return language === "tr" ? tr : en;
}

