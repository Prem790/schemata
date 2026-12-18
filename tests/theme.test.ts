import { describe, expect, it } from "vitest";
import { THEME_STORAGE_KEY, parsePreference, resolveTheme, themeScript } from "@/lib/theme";

describe("theme", () => {
  it("reads only known preferences and falls back to system", () => {
    expect(parsePreference("light")).toBe("light");
    expect(parsePreference("dark")).toBe("dark");
    expect(parsePreference("system")).toBe("system");
    expect(parsePreference(null)).toBe("system");
    expect(parsePreference("purple")).toBe("system");
  });

  it("resolves system to the OS setting and keeps explicit choices", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  function runScript(stored: string | null, systemDark: boolean) {
    const classes = new Set<string>();
    const root = {
      classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) },
      style: { colorScheme: "" },
    };
    const env = {
      document: { documentElement: root },
      localStorage: { getItem: (k: string) => (k === THEME_STORAGE_KEY ? stored : null) },
      window: {
        matchMedia: () => ({ matches: systemDark, addEventListener() {} }),
        addEventListener() {},
      },
    };
    new Function("document", "localStorage", "window", themeScript)(env.document, env.localStorage, env.window);
    return { dark: classes.has("dark"), scheme: root.style.colorScheme };
  }

  it("head script applies the same rules before paint", () => {
    expect(runScript(null, true)).toEqual({ dark: true, scheme: "dark" });
    expect(runScript(null, false)).toEqual({ dark: false, scheme: "light" });
    expect(runScript("light", true)).toEqual({ dark: false, scheme: "light" });
    expect(runScript("dark", false)).toEqual({ dark: true, scheme: "dark" });
  });

  it("head script never throws when storage is blocked", () => {
    const blocked = { getItem: () => { throw new Error("denied"); } };
    expect(() =>
      new Function("document", "localStorage", "window", themeScript)({}, blocked, {}),
    ).not.toThrow();
  });
});
