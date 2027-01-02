"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

/** The gallery's language list. Choosing one applies it; without JavaScript the form's own button does. */
export function LanguageFilter({ languages, value }: { languages: string[]; value: string }) {
  const router = useRouter();
  const [loading, start] = useTransition();
  return (
    <form action="/repos" className="flex items-center gap-3" aria-busy={loading}>
      <label htmlFor="language" className="text-sm font-semibold">
        Language
      </label>
      <select
        key={value}
        id="language"
        name="language"
        defaultValue={value}
        onChange={(e) => {
          const language = e.target.value;
          start(() => router.push(language ? `/repos?${new URLSearchParams({ language })}` : "/repos", { scroll: false }));
        }}
        className="h-10 min-w-44 rounded-md border bg-card px-3 text-base shadow-sm transition-colors hover:border-input max-md:h-11 md:text-sm"
      >
        <option value="">All languages</option>
        {/* A language from the address that has no maps still shows as chosen. */}
        {(value && !languages.includes(value) ? [value, ...languages] : languages).map((l) => (
          <option key={l} value={l}>
            {l}
          </option>
        ))}
      </select>
      <noscript>
        <button className="h-10 rounded-md bg-secondary px-4 text-sm font-semibold">Apply</button>
      </noscript>
    </form>
  );
}
