# Session instructions: resume the UI polish

Read `docs/session-ui-polish.md` first: it is the full brief and every rule in it still applies (no commits, no changes to
`packages/core/src` or `packages/twin/src`, update tests that assert changed text, never loosen assertions, report evidence).

The previous session crashed on a server error after finishing items 1 and 2. Its work is in the working tree, uncommitted
(`git status` shows it: boot progress components and tests, Summon button styles, `vercel.json` headers, vite config).

## Do now
1. Review what items 1 and 2 left in the tree: run each app's typecheck, unit tests and build. Fix anything broken. Confirm
   the `vercel.json` headers are valid and that the Summon button contrast is measured by a script. Record before/after load
   numbers if the earlier session measured them (look in `docs/perf/`); do not re-run any measurement that has no timeout.
2. Delete the temporary `apps/*/.baseline/` folders and any scratch files under `/tmp` you no longer need; confirm with `git status`.
3. Do items 3, 4, 5 and 6 of the original brief.

## Avoid the hangs seen last time (they wasted most of an hour)
- Every command that starts a browser, a server or a test runner must be wrapped in `timeout` (for example `timeout 300`), and any
  script you write must have its own overall timeout and must close browsers and servers in a `finally`.
- For item 5 (Firefox and WebKit), use Playwright's own test runner with projects for `firefox` and `webkit` and a per-test timeout,
  not the custom `docs/perf/measure-load.mjs` script, which hung in both browsers. If PGlite does not start in a browser within the
  timeout, record that as the finding, show the friendly browser-requirement message in the app instead of an endless spinner, and
  document it in the README limits.
- Kill any `vite preview` you start before you finish.

## Final
Run `pnpm --filter core test`, each app's unit tests, typechecks, builds and Chromium e2e (each wrapped in `timeout`). Update any
README text that quotes a result in the old six-decimal headline form so it matches what the app now shows. Report counts, every
file changed, before/after load times and what you could not do.
