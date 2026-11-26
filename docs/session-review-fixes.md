# Session instructions: fix the independent review findings

Work only inside this repository. Follow `.kiro/steering`. Do not commit. Never weaken a money rule, a test or a property; never
loosen an assertion to make it pass. Wrap every test, build, server, browser or Playwright command in `timeout`.
Independent reviewers checked the core, the apps and the power. Their reproduction scripts are in `.run/review-core/`,
`.run/review-apps/` and `.run/review-power/` (some reference `/tmp/...` paths or need packages resolved from the repo: adjust a
copy, never the originals). For EACH finding below: add a regression test in the repo's own suite that FAILS on the current code
(keep the output), fix, show it passes. Report before/after per finding. Keep every README and spec claim exactly true; where a
claim cannot be made true, correct the claim.

## Core (`packages/core`)
1. HIGH. The suite fails on a busy machine: `tests/helpers/arbitraries.ts` uses `PROPERTY_TIME_LIMIT_MS = 45_000` with
   `markInterruptAsFailure: true`, so a slow run reports `ossuaryZeroDrift`, `stormDeterminism`, `blockedGhosts` as FAILED. A judge's
   laptop must not see red because it is slow. Make properties robust: run the configured number of runs without a wall-clock
   interrupt counted as failure (or scale runs, never silently reduce coverage below the documented minimum), set vitest timeouts
   generously, and keep the whole suite reasonable. Prove it: run the full core suite while a CPU-burning process loads all cores
   (for example `node -e` busy loops on every core under `timeout`), and it must pass.
2. HIGH. A refund webhook that arrives after the pot was paid out returns 500 forever and writes no inbox row:
   `webhooks/apply.ts` only catches `RefundCapExceededError`; `NormalBalanceViolationError` (revenue/pot would cross its normal
   balance) escapes and rolls back. Repro `.run/review-core/f1_refund_after_payout.ts`. Fix: a refund that cannot be applied for a
   money reason must be recorded (rejected or parked with a clear reason) and answered with a non-retryable status the rail will not
   retry forever (consistent with how other rejections are answered), and the outbox/report must reflect it. No money moves.
3. MEDIUM. The refund cap can be bypassed through `postTransaction({ kind: 'refund', paymentId, ... })`: no cap check
   (README: "Refunds never exceed captured"). Fix: either reject `kind: 'refund'` in `postTransaction` (refunds only through
   `refund()`), or apply the same cap check there. Pick the safer one and document it.
4. MEDIUM. Concurrency is argued, not tested, because PGlite serialises transactions. Do NOT claim it is tested. Either add a
   real-Postgres concurrency test that runs when a `DATABASE_URL` is set (two connections, same key; two refunds racing; skipped
   otherwise with a clear message), or state precisely in the README which concurrency guarantees rely on Postgres locking and are not
   exercised by the PGlite suite. Prefer adding the optional test.
5. MEDIUM-LOW. The outbox can deliver `payment.refunded` before `payment.captured` when a parked refund is applied with its capture
   (same `nextAttemptAt`, ordered by random UUID). Fix: deliver messages for the same payment in creation order (add a monotonic
   sequence column or created-at with a tiebreak), with a test that never sees refunded before captured over many runs.
6. LOW. Self-cancelling capture legs inflate the refund cap, and `allocateRefund` then throws a plain `Error` (a 500 loop on the
   webhook path). Fix: compute the cap from net movement, and make every refund failure a typed error that the webhook path handles.
7. LOW. A refund webhook for a payment captured through the ledger API (`postTransaction kind: 'capture'`) is parked forever. Either
   make capture state come from the ledger as well, or document that payments captured outside webhooks cannot receive webhook refunds
   and reject (not park forever) such refunds with a clear reason.
8. LOW. The headline drift total nets lost against conjured money, so the twin's headline understates its damage (double-tap losses
   cancel). Fix: the headline number shown in both apps and in the CLI summary must be the gross damage (lost + conjured, or show both
   clearly) and the property for Ossuary must still check every account is zero. Update README numbers to the new headline.
9. LOW. A partial refund sets the payment state to `refunded`. Add `partially_refunded` (spec change in `.kiro/specs`) if it does not
   break the documented flows, otherwise document it.

## Power (`power/`)
1. HIGH. ReDoS: `/([A-Z]+)([A-Z][a-z])/g` in `power/mcp/src/checker.ts` `identifierParts` is quadratic (32k capitals: seconds; the
   262,144-char input limit: minutes) and freezes the single-threaded MCP server. Fix with a linear algorithm (no nested quantifier
   backtracking), cap identifier length, and add a test that a 262,144-char input of capitals completes fast (assert under 1 s).
2. HIGH. The checker misses bugs its README table says it flags: `UPDATE ... SET updated_at = now(), balance = balance - 5` (only the
   first SET column is checked); `this.balance = this.balance - amount`; Prisma `{ balance: { increment } }`; knex `.increment(
   'balance', …)`; signature compares `headers['x-signature'] == expected`, `!== computed`, `computeHmac(body) === header`,
   `mac.toString('hex') === provided`; untyped float money `total += t.amount / 100`, `return dollars * 100`. Fix each, with tests, or
   narrow the README claim to what is actually detected. Keep false positives low (see 10).
3. MEDIUM. One mention anywhere in a file (even inside a string) silences a rule for the whole file. Scope evidence to code, not strings
   or comments, and to the relevant function or call site where practical.
4. MEDIUM. Webhook handlers are only recognised if the word "webhook" appears. Also recognise common route handlers that read a request
   body and change payment state (for example `app.post('/hooks/...')` with `req.body` and a state change).
5. MEDIUM. `ossuary_run_poltergeist` timeout kills only the tsx parent; the real run keeps going as an orphan. Spawn in its own process
   group (`detached: true`) and kill the whole group on timeout, or run the CLI with node's own loader without a second process. Test it.
6. MEDIUM. The tool's `drifted` flag uses only the signed `drift.total`, so a double payout (+x/−x) reports no drift. Use every account
   and the lost/conjured totals. Update the hook and skills wording that says "driftTotal must be 0" to the correct check.
7. MEDIUM. Started in a project without the marker files, the server falls back to this repo as the workspace, so `check_money_code`
   with a relative path fails in the user's project (README says it works in any project). Use the process working directory (or the
   MCP roots if the client provides them) as the workspace for check/explain; keep the poltergeist tool requiring the Ossuary repo.
8. MEDIUM. `plugin.json` paths depend on the working directory (`node ./mcp/dist/server.js` only starts from `power/`;
   `"steering": ["../.kiro/steering"]` points outside the power folder). Make the power self-contained: steering it needs copied or
   referenced inside `power/`, and a launch command that works from the repo root and from `power/` (document how Kiro resolves it, or
   use a path relative to the plugin file if the format supports it). Do not claim an install route you have not verified.
9. LOW-MEDIUM. `ossuary_run_poltergeist` is annotated `readOnlyHint: true` / `openWorldHint: false` but executes workspace code.
   Correct the annotations and the README line "No tool runs a shell…" to state exactly what it runs.
10. LOW. False positives: `dataTransfer` flagged as a transfer, `'refund page viewed'` string flagged, `totalPages`/`feeBps`/`totalWidth`
    flagged as float money, the repo's own `paidThisRound: number`. Fix with tests; re-run the checker over the whole repo and report.
11. LOW. Snippets skip the file-type check that paths get (`filename: "pay.py"` analysed as TypeScript). Apply the same check.
12. LOW. CI: add a step that rebuilds `power/mcp/dist` and fails on a diff (`git diff --exit-code`); make the smoke test not rewrite the
    committed dist in place; pin the Kiro CLI install in `money-audit.yml` (or verify a checksum) and make the verdict parsing robust to a
    PR diff that contains the words "VERDICT: PASS" (for example require the verdict as the only content of the final line produced by the
    agent, and treat any ambiguity as FAIL). Document the residual prompt-injection risk honestly.

## Apps
1. MEDIUM. Tip Jar delivery log sorts as text (`SELECT seq::text AS seq … ORDER BY seq DESC` sorts the alias): newest-first is wrong and
   new rows drop out of the 20-row list. Order by the numeric column. Test with more than 100 deliveries.
2. MEDIUM. Tip Jar: after "Reset jar" the haunted switch still shows on but the new rail is not haunted (`RailConsole` initial state
   never re-syncs; not keyed by jar). Fix so the switch always reflects the current rail.
3. MEDIUM-LOW. Tip Jar: a chargeback after any refund is always rejected with a false message ("more than this tip received") because the
   button sends `tip.captured`, not the remaining amount. Charge back the remaining amount (or ask for an amount), make the message state
   the real reason and the remaining amount, and fix the README line.
4. LOW. Tip Jar: a tip in flight during "Reset jar" is announced as sent but lands in the archived jar. Disable actions during reset, or
   announce correctly.
5. LOW. Tip Jar: leaving the Poltergeist page mid-storm orphans the storm and re-enables the button (two storms at once). Keep the run state
   outside the component (or make the run cancellable) so returning shows it is still running.
6. LOW. Tontine storm duration: README says about 12 s; measure on this machine when idle (stop other heavy processes you started) and
   state the measured range honestly.
7. LOW. Tontine and Tip Jar unit tests time out under load (60 s). Same fix as core 1 for app suites; prove under load.
8. LOW. Tontine: switching circles during an action jumps back to the old circle when it finishes. Reload the currently selected circle.
9. LOW. Second-tab console warnings about unused preloads: avoid preloading in a tab that will not boot the database, or accept and document.

## Final
Run the full suites of core, twin, both apps and the power (each under load as in core 1, and once normally), typechecks, builds, the
power's dist reproducibility check, both apps' Playwright e2e (Chromium), and the poltergeist CLI for seed 7 (report the new headline
numbers). Update README numbers that changed. Report every file changed, before/after for each finding, and anything not done.
