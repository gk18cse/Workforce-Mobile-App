import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { syncNativeStatusBar } from '../lib/capacitor';
import { ThemeProviderContext, type Theme, type ThemeProviderState } from './themeContext';

interface ThemeProviderProps {
  children: ReactNode;
  defaultTheme?: Theme;
  storageKey?: string;
}

function getSystemTheme(): 'dark' | 'light' {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

function readStoredTheme(storageKey: string, fallback: Theme): Theme {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const value = window.localStorage.getItem(storageKey);
      if (value === 'light' || value === 'dark' || value === 'system') {
        return value;
      }
    }
  } catch {
    // Ignore localStorage access errors in restricted environments.
  }
  return fallback;
}

export function ThemeProvider({
  children,
  defaultTheme = 'light',
  storageKey = 'wf_theme',
}: ThemeProviderProps) {
  const [theme, setThemeState] = useState<Theme>(() => readStoredTheme(storageKey, defaultTheme));

  const resolvedTheme: 'dark' | 'light' =
    theme === 'system' ? getSystemTheme() : theme;

  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(resolvedTheme);
    void syncNativeStatusBar(resolvedTheme);
  }, [resolvedTheme]);

  const setTheme = useCallback(
    (newTheme: Theme) => {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(storageKey, newTheme);
        }
      } catch {
        // Ignore storage write errors.
      }
      setThemeState(newTheme);
    },
    [storageKey]
  );

  const value = useMemo<ThemeProviderState>(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
    }),
    [theme, resolvedTheme, setTheme]
  );

  return <ThemeProviderContext.Provider value={value}>{children}</ThemeProviderContext.Provider>;
}
