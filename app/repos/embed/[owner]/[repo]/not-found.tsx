/** Shown inside someone else's page, where a map was embedded and there is none to show. */
export default function EmbedNotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-start justify-center gap-3 p-6">
      <h1 className="text-xl font-semibold">No map to show here yet</h1>
      <p className="max-w-md text-sm text-secondary-foreground">This repository hasn&apos;t been mapped, or its address is wrong. Open it on Schemata to make the map.</p>
      <a href="/" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold underline decoration-input underline-offset-4 hover:text-link">
        Open Schemata
      </a>
    </main>
  );
}
