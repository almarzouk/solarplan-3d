'use client';

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

export type Locale = 'de' | 'en';
/** Both languages stand side by side at the place of use, so neither can be forgotten. */
export type T = (de: string, en: string) => string;

const Ctx = createContext<{ locale: Locale; t: T; setLocale: (l: Locale) => void }>({ locale: 'de', t: (de) => de, setLocale: () => {} });

export function I18nProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
  const [locale, set] = useState(initial);
  const t = useCallback<T>((de, en) => (locale === 'en' ? en : de), [locale]);
  const setLocale = (l: Locale) => {
    document.cookie = `sp_locale=${l}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = l;
    set(l);
  };
  return <Ctx.Provider value={{ locale, t, setLocale }}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);
