import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { strings, type StringKey } from '../i18n/strings';

export type Language = 'en' | 'zh';

const column: Record<Language, 0 | 1> = { en: 0, zh: 1 };

const STORAGE_KEY = 'demo-bank-language';

/**
 * The language the app starts in when nobody has chosen one yet. English, unless the app was
 * started with VITE_DEFAULT_LANGUAGE=zh. That switch exists so the same journey files can be
 * replayed against the second language without touching the login page.
 */
const DEFAULT_LANGUAGE: Language = import.meta.env.VITE_DEFAULT_LANGUAGE === 'zh' ? 'zh' : 'en';

/** The language survives a reload, because every reload ends the session and shows the login page again. */
function storedLanguage(): Language {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === 'zh' || stored === 'en' ? stored : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export type Translate = (key: StringKey, vars?: Record<string, string | number>) => string;

interface I18nValue {
  language: Language;
  setLanguage: (language: Language) => void;
  t: Translate;
}

const I18nContext = createContext<I18nValue | null>(null);

/**
 * Holds the chosen language. The toggle sits on the login page, before login, like the real
 * app. Translation keys never reach the DOM: only the translated text does.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(storedLanguage);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage can be switched off in the browser. The language then lasts until the next reload.
    }
  }, []);

  const t = useCallback<Translate>(
    (key, vars) => {
      let text: string = strings[key][column[language]];
      if (vars) {
        for (const [name, value] of Object.entries(vars)) {
          text = text.replaceAll(`{${name}}`, String(value));
        }
      }
      return text;
    },
    [language],
  );

  const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}
