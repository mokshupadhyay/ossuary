# Session instructions: final submission pass (Kiroween 2026, deadline 4 Dec 2026 14:00 PT)

Work only inside this repository. Follow `.kiro/steering`. **Do not commit and do not push.** Never weaken a money rule, a test or a
property; never loosen an assertion to make it pass. Wrap every test, build, server, browser or Playwright command in `timeout`
(for example `timeout 600`), kill any server you start, and keep every claim in the docs exactly true.
State today's baseline first (already measured on 2026-11-27, all green): core 367 passed + 6 skipped (57 files), the-tontine 125
(24 files), haunted-tip-jar 111 (25 files), power MCP 285 (13 files); type checks pass; both app builds pass; Chromium e2e passes
(Tontine 10, Tip Jar 4). The working tree is clean at the start.

## Part A. Independent submission audit (do this first; fix only documentation and small evidence gaps)
1. Read `README.md`, `docs/KIRO_USAGE.md` and everything in `docs/submission/`. For every factual claim (numbers, file paths,
   commands, URLs, drift figures such as 11,434.22 USDC, feature lists, "how Kiro was used") check it against the code or by running
   the command. List each wrong or unverifiable claim and fix the text (or remove the claim). Do not change behaviour.
2. Check the Kiroween rules against the repo: public repository, an OSI licence visible in About (`LICENSE` is MIT), `/.kiro` at the
   root and not git-ignored, specs, hooks, steering and the power are all present and described, no secrets or keys anywhere in the
   tree or history (search for key-like strings and `.env` files), and the licences of any fonts, images or audio are stated.
3. Check `docs/submission/video-script.md` against the apps as they are now: every button label, number and step in the script must
   match what the production build shows. Fix the script, not the app.
4. Write the result as a short table in your final report (claim, where, verdict, what you changed).

## Part B. Close the last documented gap: run the storm on the circle's own accounts
This is "Open Question Q2" in `.kiro/specs/the-tontine/design.md` and the follow-up in `docs/polish-followups.md`. Use the spec
workflow: first update the Tontine spec (resolve Q2 in the design, add requirements and tasks), then implement from the tasks.
1. Create the branch `feature/storm-on-circle-accounts` from `main` and do all of Part B there. If the work cannot be finished
   safely, switch back to `main`, leave `main` untouched, and report exactly what blocked you. Never leave half-done changes on `main`.
2. In `packages/core/src/poltergeist/sut.ts`, let `ossuaryFactory` accept an optional `accounts` argument, for example
   `{ pot: AccountId, members: Record<MemberRef, AccountId> }`, that adopts existing accounts instead of creating storm-scoped ones.
   Map the storm's five fixed members (`m0` to `m4`) to the circle's first five seats; refuse a circle with fewer than five members
   with a typed error. Storm payouts must go through the same `payout` path the Tontine uses, under idempotency keys.
3. The drift meter must not count the circle's existing balances as drift: expected values start from the balances before the storm.
4. Add property tests: zero drift on adopted accounts for random seeds; the circle's balances after the storm equal the balances
   before plus the storm's honest effects; the whole ledger still sums to zero; determinism still holds for the same seed. Run a
   mutation check for each new property (break the source once, see the property fail, restore, confirm with `git diff`), and add the
   rows to `docs/MUTATION_EVIDENCE.md`.
5. Make the Tontine app run its storm on the circle's own accounts and change its text so it states what is now true (no longer
   "the circle's books are untouched" if they are not). Update its tests, Playwright e2e (1280 px and 390 px), README, `docs/KIRO_USAGE.md`
   and `docs/polish-followups.md`. The Haunted Tip Jar must behave exactly as before.
6. Run everything: `pnpm --filter core test`, both apps' tests, type checks, builds, the power's tests and both apps' e2e. Everything
   that passes today must still pass; report the new counts and update every document that quotes a count.

## Final report
Counts for every suite before and after, every file changed, the audit table, what you could not do, and how to merge the branch
(do not merge it yourself).
