# Preparing the repository gallery

Use the same database and engine version for the CLI, app and worker. The worker runs the model calls. For local testing, use an isolated database and set LLM_PROVIDER to mock for both processes. Production excludes mock analyses. For a real seed, configure the model, LLM_PRICES and spend caps before starting. A GitHub token helps avoid unauthenticated API limits on a long list.

## Preview

```sh
npm run repo:seed -- --dry-run
npm run repo:seed -- --list scripts/seed-repos.txt --limit 10 --dry-run
```

The plan counts unique repositories in list order. Blank lines and comments starting with # are ignored. A list can contain owner/repo names or GitHub URLs. The estimate uses the spend guard's seven-day median positive analysis cost, with a $0.05 fallback. Without a database the preview uses that fallback. The estimate assumes every selected entry needs a fresh analysis. It makes no GitHub or model calls and queues no work.

## Run when ready

A live worker can incur charges. Keep the matching worker running during the seed. Start with a small batch, then omit the limit to process the full list.

```sh
npm run repo:seed -- --limit 5 --concurrency 2
npm run repo:seed -- --concurrency 2
```

The default concurrency is two. The CLI will accept one to eight concurrent jobs. The worker also has its own concurrency setting. Limit selects the first N entries, including those already cached.

The CLI verifies each current GitHub head. An analysis for the same commit and engine is reused. If a job already exists, the CLI waits for it. Otherwise it reserves an admin run that counts toward the spending limits but does not consume a user's daily allowance. The worker skips archives over 50 MiB compressed before calling the model. Regular interactive analyses retain their large-repository fallback.

## Best of two (default)

Two runs of the same commit can differ noticeably, and the gallery is what visitors see first. By default the seed
makes **two analyses per repository and keeps the better one** (`--best-of 2`, so the estimate doubles, about $10 for
the full list). The second run is forced; both are scored by the same deterministic check (`analysisQuality` in
`lib/repo/seed.ts`: arrows through boxes, visible crossings, unreachable boxes, a main flow of three or more steps,
hover-only crossings, a little credit for depth) and the better one is saved. The run count is stored with the
analysis, so rerunning the list resumes without paying again. Use `--best-of 1` for a single run, or `3` at most.
The report shows `runs` and which analysis was `kept` (`earlier` or `latest`).

## Results and recovery

The table and `dist/seed-results.json` include the status, elapsed seconds, cost, parts, crossings and any failure reason. Each invocation replaces the report, including a preview. The database is the source of truth for resuming. Copy a report before another invocation if you need its per-run costs.

- **seeded** means a new analysis completed. Check the mock flag before expecting it in a production gallery.
- **cached** and **shared** carry no new cost for this invocation.
- **skipped** means the archive exceeded the seed limit.
- **budget** stops new reservations. Existing jobs can finish. Repeat after the rolling budget has capacity.
- **pending** stops the batch after ten minutes of waiting. Check the worker before rerunning. The queued job is left intact.
- **failed** includes a reason. Other entries continue. Failed or pending jobs cause a nonzero exit. A null USD value indicates an unknown cost.

Rerun the same list to reuse completed work and retry outstanding entries. Gallery pages show repositories with at least ten stars, sorted by stars and then analysis time. Language comes from the largest measured language in the saved analysis. Older maps without language data appear under All languages.
