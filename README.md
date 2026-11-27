# Ossuary 🦴

> Poltergeist-proof money. A Kiro skeleton for payment code that survives duplicate webhooks, double-taps, retries and crashes.

**Hackathon:** Kiroween 2026 · **Category:** Skeleton Crew · **Demo video:** [YouTube](https://youtu.be/ycrSBX2NuRA) · **Live apps:** [The Tontine](https://ossuary-the-tontine.vercel.app) · [Haunted Tip Jar](https://ossuary-haunted-tip-jar.vercel.app)

![The Tontine: Summon the Poltergeist with seed 7 and 200 events. Ghosts cross two lanes; Ossuary buries all 73, Vibe Pay lets 50 through and its drift gauge climbs to 11,434.22 USDC while Ossuary's stays at 0.00 USDC.](docs/img/storm-tontine.gif)

| The Tontine | Haunted Tip Jar |
|---|---|
| ![The Tontine's seeded circle, The Midnight Circle: five candles around a coffin holding a 150.00 USDC pot, round 2 of 5, with Mateo late and Nkechi still owing.](docs/img/tontine-circle-desktop.png) | ![Haunted Tip Jar for Spooky Streams: a stream goal at 31.25 of 100 USDC, the Send a tip form, and recent tips with Refund and Chargeback buttons.](docs/img/tipjar-jar-desktop.png) |
| ![The Tontine after the storm, seed 7, 200 events: the lanes rest with 73 buried and 0 through on Ossuary, 23 buried and 50 through on Vibe Pay; Ossuary drift 0.00 USDC; Vibe Pay drift 11,434.22 USDC (lost 8,652.75 + conjured 2,781.47; net 5,871.28), with money lost 8,652.746803 and conjured 2,781.470452 USDC in the detail rows, 4 members paid twice.](docs/img/tontine-storm-desktop.png) | ![Haunted Tip Jar after the storm, seed 7, 200 events: Ossuary drift 0.00 USDC with 73 ghosts buried; Vibe Pay drift 11,434.22 USDC with 50 ghosts through, and a table of ghosts by fault with exact amounts.](docs/img/tipjar-storm-desktop.png) |

At 390 px wide: [Tontine circle](docs/img/tontine-circle-mobile.png) · [Tontine storm](docs/img/tontine-storm-mobile.png) · [Tip Jar](docs/img/tipjar-jar-mobile.png) · [Tip Jar storm](docs/img/tipjar-storm-mobile.png). The images were taken from the local production builds with Playwright ([`docs/img/capture.mjs`](docs/img/capture.mjs)).

## Try it in 60 seconds
Nothing to install. Both apps run Postgres inside the browser tab.

1. Open **[The Tontine](https://ossuary-the-tontine.vercel.app)**. Scroll to **Summon the Poltergeist**, leave Seed at `7` and Events at `200`, and click **Summon the Poltergeist**.
2. Watch the ghosts cross both lanes (11 to 12.5 seconds: 11.0–12.4 s, median 11.5 s, over 5 runs on the production build in Chromium on an idle M-series MacBook, 2026-11-23). You should see **Ossuary drift 0.00 USDC** and **Vibe Pay drift 11,434.22 USDC** (hover it for the exact 11,434.217255), and a line saying the circle's books are untouched. Drift is gross: money lost (8,652.75 USDC) plus money conjured (2,781.47 USDC). The signed net, 5,871.28 USDC, is shown beside it; it is not the headline because a payout sent twice cancels out of it.
3. Open **[Haunted Tip Jar](https://ossuary-haunted-tip-jar.vercel.app)**, click **Summon the Poltergeist** in the top bar, then the button. The same storm gives the same two numbers: `Storm finished: drift 0.00 USDC on Ossuary, 11,434.22 USDC on Vibe Pay (seed 7, 200 events).`

Checked on the live apps on 2026-11-27, after `main` (commit `f9c93c7`) was pushed and Vercel redeployed both: seed 7, 200 events gives Ossuary drift 0.00 USDC and Vibe Pay drift **11,434.22 USDC** (lost 8,652.75 USDC + conjured 2,781.47 USDC; net 5,871.28 USDC). Before that push the live apps ran `83cd4bd`, which led with the signed net.

From a clone (`pnpm install`), the same engine runs from the command line:

```
pnpm poltergeist --seed 7 --events 2000 --target twin
```

For the twin that prints `Drift: 120581.698802 USDC (lost 88043.008732 + conjured 32538.690070; net 55504.318662)   double-credited members 5`; `--target ossuary` prints `Drift: 0.000000 USDC (lost 0.000000 + conjured 0.000000; net 0.000000)`. The CLI numbers differ from the browser's at 200 events because the apps ask the generator to include every fault type at least once (`ensureEveryFault: true`) and the CLI does not.

## How lean is the skeleton
Measured on 2026-11-23 from the repository root. Lines are physical lines from `wc -l`, so they include comments and blank lines.

| What | Measured | Command |
|---|---|---|
| Core skeleton (`packages/core/src`, `.ts`, without `poltergeist/`): ledger, idempotency, webhooks, outbox, schema | 1,940 lines in 27 files (1,756 non-blank) | `find packages/core/src -name '*.ts' -not -path '*/poltergeist/*' \| xargs cat \| wc -l` |
| Core SQL migrations (generated `meta/*.json` not counted) | 100 lines | `find packages/core/src/migrations -name '*.sql' \| xargs cat \| wc -l` |
| Poltergeist engine and drift meter (`packages/core/src/poltergeist`) | 2,156 lines in 17 files | `find packages/core/src/poltergeist -name '*.ts' \| xargs cat \| wc -l` |
| The Tontine `src` (`.ts`, `.tsx`) | 3,027 lines, plus 1,362 lines of CSS | `find apps/the-tontine/src -name '*.ts' -o -name '*.tsx' \| xargs cat \| wc -l` (CSS: `-name '*.css'`) |
| Haunted Tip Jar `src` (`.ts`, `.tsx`) | 3,027 lines, plus 256 lines of CSS | `find apps/haunted-tip-jar/src -name '*.ts' -o -name '*.tsx' \| xargs cat \| wc -l` (CSS: `-name '*.css'`) |
| Vibe Pay twin, for comparison | 185 lines | `wc -l < packages/twin/src/index.ts` |
| Tests: core | 373 in 57 files; 367 run on PGlite, and the 6 in `tests/integration/postgresConcurrency.test.ts` are skipped unless `DATABASE_URL` points at a real Postgres | `pnpm --filter core test` |
| Tests: The Tontine | 125 in 24 files, plus 5 Playwright tests run at 2 widths | `pnpm --filter the-tontine test`; `grep -c '^test(' apps/the-tontine/e2e/*.ts` |
| Tests: Haunted Tip Jar | 111 in 25 files, plus 4 Playwright tests | `pnpm --filter haunted-tip-jar test`; `grep -c '^test(' apps/haunted-tip-jar/e2e/*.ts` |
| Tests: the power's MCP server | 285 in 13 files | `pnpm --dir power/mcp test` |

Neither app reaches into core's internals: every import is `@ossuary/core` or `@ossuary/core/poltergeist` (`grep -rhoE "from '@ossuary/core[^']*'" apps/*/src \| sort \| uniq -c`).

## The problem
AI writes payment code that works in the demo and loses money in production. A webhook arrives twice and a user is paid twice. A double-tap charges twice. A crash mid-transfer leaves money nowhere.

## What's in the skeleton
| Folder | What it is |
|---|---|
| `packages/core` | Double-entry ledger, idempotency keys, signed webhooks, outbox, the poltergeist engine and drift meter |
| `power/` | The Ossuary Kiro power: steering, skills and an MCP server |
| `apps/the-tontine` | A savings circle built on the skeleton |
| `apps/haunted-tip-jar` | Streamer tips, built through the power |

To build a third app on the skeleton, follow [`docs/ADD_AN_APP.md`](docs/ADD_AN_APP.md): copy the Tip Jar's config, open PGlite, post through `@ossuary/core`, point the poltergeist at it and add a Vercel project. It was checked by following it in a throwaway app, which posted one transaction and ran one storm, then was deleted.

## How Kiro was used
Full write-up, with the commands behind every number: [`docs/KIRO_USAGE.md`](docs/KIRO_USAGE.md). Mutation runs for every core property: [`docs/MUTATION_EVIDENCE.md`](docs/MUTATION_EVIDENCE.md).

- **IDE, then the CLI headless.** The first spec, [`ledger-core`](.kiro/specs/ledger-core), was generated, revised and run in the Kiro IDE: 44 task executions are recorded in its `tasks.meta.json`. The later sessions ran `kiro-cli chat --no-interactive`, one instruction file each, under `docs/session-*.md`: the power, both apps and the polish passes. The Vibe Pay twin also came from one headless CLI run. Kiro Web and Crew were not used.
- **Specs.** Six specs in [`.kiro/specs`](.kiro/specs), with 66 requirements and 181 tasks, all ticked. The vibe-coded comparison is the twin: 185 lines from a one-paragraph prompt. With seed 7 and 2,000 events, Ossuary blocks all 728 ghosts with 0 drift. The twin lets 526 through and drifts 120,581.698802 USDC gross (88,043.008732 lost, 32,538.690070 conjured; net 55,504.318662).
- **Steering.** Six files in [`.kiro/steering`](.kiro/steering): four always included, two by file match.
- **Hooks.** Four IDE hooks in [`.kiro/hooks`](.kiro/hooks): a money guard on save, a test run after each task, a webhook-handler check, and a "Summon the poltergeist" button.
- **Custom agent.** [`money-auditor`](.kiro/agents/money-auditor.json) is a read-only reviewer that ends with `VERDICT: PASS` or `FAIL`. The PR workflow `money-audit.yml` runs it in CI, but only when a `KIRO_API_KEY` repository secret exists. Kiro API keys need a paid plan, and this project was built on the free plan, so the workflow skips itself and has not run on GitHub. The agent was run locally instead.
- **MCP and the power.** [`power/`](power) bundles the steering, 3 skills and an MCP server with 3 tools: `ossuary_check_money_code`, `ossuary_run_poltergeist` and `ossuary_explain_rule`. It has 285 tests.
- **Property-based testing.** 22 fast-check property files across core, the apps and the power. Each one is listed in the write-up with the mutations it was checked against. All 13 core properties were re-run against one break each on 2026-11-22, and all failed ([`docs/MUTATION_EVIDENCE.md`](docs/MUTATION_EVIDENCE.md)).

Known limits: CI has passed on GitHub six times, most recently on the current head `f9c93c7` (run 45898107302, 6m26s, both jobs); the "install power from folder" route is unconfirmed, because Kiro CLI 3.3.0 has no `powers validate` (manual steps in [`power/README.md`](power/README.md)); the twin is less naive than expected ([`packages/twin/PRODUCED.md`](packages/twin/PRODUCED.md)); PGlite logs one harmless `ErrnoError` in the browser; and the demo path is tested in Chromium and Firefox only (WebKit, below).

## Correctness properties
Every property is a fast-check test on an in-process Postgres (pglite). Each one was shown to **fail** against a deliberate break (mutation-checked). The break, command and failing assertion for each are in [`docs/MUTATION_EVIDENCE.md`](docs/MUTATION_EVIDENCE.md).
| Property | Test |
|---|---|
| Ledger always sums to zero | `packages/core/tests/property/entrySum.property.ts` |
| One effect per idempotency key | `packages/core/tests/property/idempotency.property.ts` |
| Replayed / out-of-order webhooks change nothing | `packages/core/tests/property/webhookOrder.property.ts`, `staleTimestamp.property.ts` |
| Refunds never exceed captured (`refund()` is the only way to post one: `postTransaction` rejects `kind: 'refund'`) | `packages/core/tests/property/refundCap.property.ts` |
| Crash at any step is all-or-nothing | `packages/core/tests/property/atomicity.property.ts`, `outboxDurability.property.ts` |
| The same seed gives the same storm and the same report | `packages/core/tests/property/stormDeterminism.property.ts` |
| Ossuary never drifts under the poltergeist (any seed, up to 2,000 events) | `packages/core/tests/property/ossuaryZeroDrift.property.ts` |
| The Vibe Pay twin visibly drifts, and the report names the fault | `packages/core/tests/property/twinDrifts.property.ts` |
| Every blocked ghost maps to a fault in the catalog | `packages/core/tests/property/blockedGhosts.property.ts` |

Run them: `pnpm --filter core test` (57 files, 373 tests; 64 s on 2026-11-23). The apps: `pnpm --filter the-tontine test` (125 tests) and `pnpm --filter haunted-tip-jar test` (111). The power: `pnpm --dir power/mcp test` (285). No property stops on a wall-clock limit, so a slow machine takes longer but does not fail: with 3 busy loops per core (load average about 120) every suite passed, core in 185 s, the Tontine in 106 s, the Tip Jar in 58 s and the power in 22 s.

**Concurrency.** PGlite runs one transaction at a time, so the PGlite suite does not exercise Postgres row locks. Three guarantees depend on them: one idempotency key claimed by two connections posts once, two refunds racing on one payment never both pass the cap, and one webhook delivered on several connections at once applies once. `tests/integration/postgresConcurrency.test.ts` checks these on a real server when `DATABASE_URL` is set (`DATABASE_URL=postgres://… pnpm --filter core exec vitest --run tests/integration`). It passed against Postgres 17 on 2026-11-23, and it failed when the payment-row lock in `refund()` was removed. CI does not set `DATABASE_URL`, so CI does not run it. Freedom from deadlock between webhook and plain ledger transactions is argued in `packages/core/src/webhooks/apply.ts` and not tested.

## CI
[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push and pull request. It installs with `pnpm install --frozen-lockfile` (and the same for `power/mcp`, which has its own lockfile), then runs core's tests and type check, each app's tests, type check and build, and the power's tests, type check and build, then fails if the rebuilt `power/mcp/dist` differs from the committed one. Playwright e2e runs in a separate job that installs Chromium. It has run on GitHub six times (`gh run list --repo mokshupadhyay/ossuary --limit 8`, checked 2026-11-27). Six runs passed, on `6b39848`, `c6c9260`, `515670c`, `17ae95b`, `83cd4bd` and `f9c93c7` (the last one, run 45898107302, in 6m26s), with both jobs green: "Tests, type checks and builds" and "Playwright end-to-end (Chromium)". The first, on `1eec84c`, was cancelled after 32 s when the next push replaced it. The five local commits after `83cd4bd` have not been pushed, so they have not been through CI yet.

Summon the poltergeist: `pnpm poltergeist --seed 7 --events 2000 --target ossuary|twin [--json]`. The twin in `packages/twin` was generated by a coding agent from a one-paragraph prompt and is never edited; `packages/twin/PRODUCED.md` says how, and what it does differently from what we expected.

## Load time and browsers
Measured on 2026-11-22 (the "Before" rows and the first "After" numbers) and again on 2026-11-23 after the preload became a script that skips tabs which will not open the database (the "After" rows below), with [`docs/perf/measure-load.mjs`](docs/perf/measure-load.mjs) on the production builds (`vite preview`, which does not compress), Chromium, cold cache, median of 3 runs, time from navigation to the seeded content:

| | The Tontine | Haunted Tip Jar |
|---|---|---|
| Before (no preload), unthrottled | 2,129 ms | 1,996 ms |
| After (PGlite files preloaded from `index.html`), unthrottled | 2,227 ms | 2,158 ms |
| Before, 20 Mbps and 40 ms latency | 6,959 ms | 6,805 ms |
| After, 20 Mbps and 40 ms latency | 6,884 ms | 6,824 ms |

On 2026-11-22 the preload saved about 1 to 2 %. On 2026-11-23 the unthrottled "After" numbers were 5 to 8 % slower than the 11-22 "Before" ones, on a machine that had just been under heavy load, so the preload's effect is within run-to-run noise. The preload is added only in a tab that will open the database: not in a second tab while another tab holds it, and not on the Tip Jar's overlay or poltergeist pages, so those tabs log no "preloaded but not used" warning; most of the time is downloading 15.6 MB of PGlite files (about 5.4 MB with Vercel's brotli) and starting Postgres. Both apps now show the real start-up stages (downloading, starting Postgres, migrations, seeding) instead of one message. Hashed files under `/assets/` are cached for a year; `index.html` is revalidated (`node docs/perf/check-vercel-json.mjs`). The Summon button contrast is checked by `node docs/perf/check-contrast.mjs`: 13.63:1 (Tontine) and 10.34:1 (Tip Jar) for the label.

Cross-browser, Playwright 1.65.1 on macOS 26.1, demo path of each app on the production preview (`E2E_BROWSERS=firefox,webkit pnpm exec playwright test --project=firefox --project=webkit e2e/demo.spec.ts`):

| | The Tontine | Haunted Tip Jar |
|---|---|---|
| Chromium | pass | pass |
| Firefox | pass (32.0 s) | pass (13.9 s) |
| WebKit | fail: clicks time out | fail: clicks time out |

The WebKit failures are not PGlite: in both apps PGlite starts and the seeded content appears (7.2 s Tontine, 4.2 s Tip Jar), and a storm driven by the keyboard ends with the same drift numbers and no page errors. Every Playwright click times out with "`<html>` intercepts pointer events", and the same happens on a blank page with one button (`page.setContent`), which passes in Chromium, so this Playwright WebKit build on this macOS is the cause. Safari itself was not tested. CI still runs Chromium only; the Firefox and WebKit projects are opt-in through `E2E_BROWSERS`.

## Live apps
Both apps are static sites: Postgres runs in the browser (PGlite) and nothing calls a server. Each has a `vercel.json` with the monorepo install command (`cd ../.. && pnpm install --frozen-lockfile`), its build command and `dist` as the output directory. Both are deployed on Vercel from this repo's `main` branch, one project per app, and redeploy on every push.

| App | URL | Vercel root directory |
|---|---|---|
| The Tontine | https://ossuary-the-tontine.vercel.app | `apps/the-tontine` |
| Haunted Tip Jar | https://ossuary-haunted-tip-jar.vercel.app | `apps/haunted-tip-jar` |

## Built during the hackathon
All code written after the submission period opened (30 Oct 2026). Testnet USDC on Base Sepolia only.

## Licence
MIT ([`LICENSE`](LICENSE)), for the code and for every asset in the repository. There are no third-party fonts, images or audio. Neither app bundles a font: both name fonts already installed on the viewer's system (`system-ui`, serif stacks such as Iowan Old Style, Palatino and Georgia, and `ui-monospace`). The only image an app ships is the Tontine's favicon, `apps/the-tontine/public/favicon.svg`, a three-shape candle written by hand for this project. The screenshots and the GIF in `docs/img` are captures of the two apps made with `docs/img/capture.mjs`; the emoji in them are drawn by the operating system's emoji font, not shipped by the apps. Neither app plays sound.
