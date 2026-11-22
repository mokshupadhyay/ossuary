# Session instructions: UI polish, load time, cross-browser, "add a third app" guide

Work only inside this repository. Follow `.kiro/steering`. Do not commit. Do not change the behaviour of `packages/core/src` or
`packages/twin/src`. Keep every existing test green; when a visible string changes, update the tests that assert it (never
loosen an assertion to make it pass). Respect reduced motion, keyboard focus and contrast at both desktop and 390 px. Report every
file changed, before/after measurements, and anything you could not do. Everything claimed must be backed by a command or file.

Live apps (for context): https://ossuary-the-tontine.vercel.app and https://ossuary-haunted-tip-jar.vercel.app.
Judges may only look at the page for a minute, so the first minute matters most.

## 1. First load feels broken for about 10 seconds
The in-browser Postgres (PGlite: a 9 MB wasm, a 6 MB data file; about 5.4 MB over the wire with brotli) starts, then the app seeds.
Measure it first with Playwright on the production build (`vite preview`): time from navigation to the first meaningful content,
cold cache, three runs, record the median. Then:
- Replace the single "Lighting the candles…" message (Tontine) and any equivalent in the Tip Jar with REAL staged progress that
  reflects what is actually happening (downloading the database, starting Postgres, running migrations, seeding the demo circle).
  No fake timers or invented percentages; use real events or the stage you are in.
- Add `headers` to each app's `vercel.json` so the hashed files under `/assets/` get
  `Cache-Control: public, max-age=31536000, immutable`, while `index.html` stays revalidated. Verify the built output
  names are content-hashed (they are) and that the config is valid JSON for Vercel.
- If a real speed-up is available without changing behaviour (for example preloading the wasm and data files with
  `<link rel="preload">`, or starting the database before React mounts), do it and measure again. Record before and after.

## 2. The "Summon the Poltergeist" button is too quiet
In both apps it is the hero action of the demo. Make it clearly the primary call to action: larger, high contrast (WCAG AA
against its background), a subtle glow that stops under `prefers-reduced-motion`, and a visible focus ring. Keep the wording.
Verify contrast with a script (compute ratios), not by eye.

## 3. Result text repeats itself and shows six decimals
After a storm the same sentence appears twice (a status line and a "Seed 7, 200 events…" line) and the headline shows
"5,871.276351 USDC". Show amounts to two decimals in headlines (5,871.28) and keep exact six-decimal values in the detail rows
and in a tooltip or `title`. Keep exactly ONE live-region announcement for screen readers. Do not change the underlying numbers.

## 4. The ghost lanes go blank after the storm
When a storm finishes the two lanes are empty apart from the tombstone and the hole. Leave a quiet end state: a small tally of
what was buried and what got through (the same counts already shown), or a faint graveyard, so the result still reads at a glance.
Respect reduced motion (a still picture, no animation).

## 5. Cross-browser
Today the end-to-end tests only run in Chromium. Install Playwright Firefox and WebKit (`pnpm exec playwright install firefox webkit`)
and run the demo-path test of BOTH apps in each, against the production preview. Record pass/fail per browser. If PGlite fails to
start in a browser, do not hide it: show a friendly message that names the browser requirement instead of a spinner that never
ends, and document it in the README's limits. If both pass, add Firefox and WebKit projects to the Playwright configs and to
`.github/workflows/ci.yml` only if the job time stays reasonable (say so with the numbers).

## 6. `docs/ADD_AN_APP.md`
Skeleton Crew is judged on being "flexible enough to support various use cases". Write a short guide, "Add a third app in about 10
minutes": copy which folder, which scripts and config to adapt, how to import `@ossuary/core` and the browser-safe
`@ossuary/core/poltergeist` entry, how to set up PGlite and run migrations, how to point the poltergeist at the new app, how
to add a Vercel project. PROVE the guide by following it literally in a throwaway app (for example `apps/_guide-check`) that
posts one transaction and runs one storm, run its typecheck and a test, record the commands and the minutes it took, and DELETE
the throwaway app afterwards (confirm with `git status`). Link the guide from the README.

## Final
Run `pnpm --filter core test`, each app's tests, typechecks and builds, and the e2e suites; report counts and the measured
before/after load times.
