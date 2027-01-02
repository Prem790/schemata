import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/s/abc" }));
vi.mock("@/components/session", () => ({ useSession: () => null }));
vi.stubGlobal("React", React);

function stylesheets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? stylesheets(join(dir, e.name)) : e.name.endsWith(".css") ? [join(dir, e.name)] : []));
}

/** The classes a stylesheet gives styles of their own: rules whose whole selector is one class. */
function classesOf(file: string): Set<string> {
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...css.matchAll(/([^{};]+)\{/g)].flatMap((m) => m[1].split(","));
  return new Set(selectors.map((s) => /^\.([\w-]+)$/.exec(s.trim())?.[1]).filter((c): c is string => !!c));
}

describe("stylesheets", () => {
  // A page's stylesheet stays loaded after moving to another page, so a class two of them define changes there too.
  it("never define the same class in two files", () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const file of [...stylesheets("app"), ...stylesheets("components")])
      for (const name of classesOf(file)) {
        if (seen.has(name)) clashes.push(`.${name}: ${seen.get(name)} and ${file}`);
        else seen.set(name, file);
      }
    expect(seen.size).toBeGreaterThan(50);
    expect(clashes).toEqual([]);
  });
});

describe("header account links", () => {
  it("come back to the page they are on, unless told otherwise", async () => {
    const { HeaderAccount } = await import("@/components/landing/HeaderAccount");
    expect(renderToStaticMarkup(createElement(HeaderAccount, { user: null }))).toContain('href="/login?next=%2Fs%2Fabc"');
    expect(renderToStaticMarkup(createElement(HeaderAccount, { user: null, next: "/" }))).toContain('href="/signup?next=%2F"');
  });
});
