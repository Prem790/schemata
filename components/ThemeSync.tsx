"use client";

import { useLayoutEffect } from "react";
import { THEME_STORAGE_KEY, parsePreference, resolveTheme } from "@/lib/theme";

/**
 * Puts the theme on <html> once React has drawn the page. Normally the script in <head> has already done it. Next.js
 * draws missing pages (notFound) in the browser, where that script never runs, so they stayed light in dark mode.
 */
export function ThemeSync() {
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(THEME_STORAGE_KEY);
      } catch {
        // Storage can be blocked (private mode, embedded views).
      }
      const theme = resolveTheme(parsePreference(saved), media.matches);
      document.documentElement.classList.toggle("dark", theme === "dark");
      document.documentElement.style.colorScheme = theme;
    };
    apply();
    media.addEventListener("change", apply);
    window.addEventListener("storage", apply);
    return () => {
      media.removeEventListener("change", apply);
      window.removeEventListener("storage", apply);
    };
  }, []);
  return null;
}
