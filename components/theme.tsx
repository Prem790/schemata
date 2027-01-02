"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  THEME_STORAGE_KEY,
  parsePreference,
  resolveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

// A tiny store over localStorage and the system setting, shared by every component that reads the theme.
const listeners = new Set<() => void>();
const DARK_QUERY = "(prefers-color-scheme: dark)";

function notify() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", listener);
    window.removeEventListener("storage", listener);
  };
}

function readPreference(): ThemePreference {
  try {
    return parsePreference(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "system"; // storage can be blocked (private mode, embedded views)
  }
}

function apply(theme: ResolvedTheme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

export function useTheme() {
  const preference = useSyncExternalStore(subscribe, readPreference, () => "system" as const);
  const systemDark = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(DARK_QUERY).matches,
    () => false,
  );
  const resolved = resolveTheme(preference, systemDark);

  const setPreference = useCallback((next: ThemePreference) => {
    try {
      if (next === "system") localStorage.removeItem(THEME_STORAGE_KEY);
      else localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Not saved, but still applied for this page.
    }
    apply(resolveTheme(next, window.matchMedia(DARK_QUERY).matches));
    notify();
  }, []);

  return { preference, resolved, setPreference };
}

const OPTIONS: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

/** Three-way switch: Light, Dark, System. `labels` shows the words beside the icons. */
export function ThemeToggle({ className, labels = false }: { className?: string; labels?: boolean }) {
  const { preference, setPreference } = useTheme();
  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className={cn(labels ? "flex w-full max-w-sm gap-1 rounded-xl bg-muted p-1" : "inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5", className)}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={labels ? undefined : label}
            onClick={() => setPreference(value)}
            className={cn(
              "inline-flex items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground",
              labels ? "h-10 flex-1 gap-2 px-3 text-sm font-semibold max-md:h-11" : "size-6 max-md:size-11",
              active && "bg-card text-foreground shadow-sm dark:bg-accent",
            )}
          >
            <Icon size={labels ? 16 : 13} aria-hidden />
            {labels && label}
          </button>
        );
      })}
    </div>
  );
}
