# Architecture lab

Experiments behind Diagram Engine v4 (C+0 to C+4). **Nothing here runs in production**: the app and the worker never
import from this folder. Use it to compare layouts and analysis ideas against GitDiagram on pinned repositories.

- `architecture-*.ts`: the experimental analysis (repository profile, candidate files, code signals, module
  reconciliation). These are prototypes; ideas worth keeping get moved into `lib/repo/` with their own tests.
- `*-comparison.cjs`, `c4-gallery.cjs`, `three-layouts.cjs`, `optics-layout-lab.cjs`, `layout-search.cjs`: render
  side-by-side images and galleries.
- `flow-*`, `journey-*`: runtime-journey experiments (`*.py` use Python's `ast` on the pinned source archives).
- Tests: `node --test scripts/lab/*.test.cjs`, and `tests/architecture*.test.ts` in Vitest.

Run scripts from the repository root, passing an output folder as the first argument. Keep generated images, JSON and
source archives out of git.
