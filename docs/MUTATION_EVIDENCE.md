# Mutation evidence

A **mutation** is one small, deliberate break in the source, run against a single property and then reverted. A property
counts as mutation-checked when it **fails** against the break.

All 13 properties in `packages/core/tests/property/` were re-run on **2026-11-22** with one break each. The six `ledger-core`
properties had no recorded break before this. The seven `webhooks-outbox` and `poltergeist-engine` properties already list
their breaks in each file's header, but no run had been recorded, so one break from each header was re-run here.

## Procedure

`.run/mutate.sh` (gitignored, local only) did the following for each row:

1. Copied the source file to `.run/mut/<id>.bak`.
2. Replaced exactly one occurrence of the original text with the break, and stopped if the text was not found exactly once.
3. Ran only that property: `pnpm --filter core exec vitest --run <file> -t "<Property N>"`.
4. Restored the file from the backup in an `EXIT`/`INT`/`TERM` trap, then checked `cmp -s <backup> <file>` and
   `git diff --quiet -- packages/core/src`.

Every row exited with status 1 (the property failed), and every restore check passed. Rows 4a and 4b were re-run on
2026-11-23 after the review fixes rewrote the cap computation, with a copy of the script whose restore check is only
`cmp -s <backup> <file>` (the working tree had other uncommitted changes, so `git diff --quiet` could not be used). The full logs are in `.run/mut/<id>.log`
(local only). After the runs, `git status --short` shows nothing under `packages/`.

## Results

Source paths are relative to `packages/core/src/`. Commands run from the repository root; the test path is relative to
`packages/core`.

| Spec | Property | Source file | Break | Changed line (before → after) | Command | Failing test, shortest failure message | Date |
|---|---|---|---|---|---|---|---|
| ledger-core | 1. Global entry sum is always zero | `ledger/postTransaction.ts` | Drop the first entry of every transaction when inserting. | `await tx.insert(entries).values(rows);` → `…values(rows.slice(1));` | `pnpm --filter core exec vitest --run tests/property/entrySum.property.ts -t "Property 1"` | *holds after every accepted or rejected postTransaction in any sequence*: `AssertionError: expected 806373903010n to be 0n`  | 2026-11-22 |
| ledger-core | 2. Idempotency replay leaves the ledger unchanged | `ledger/postTransaction.ts` | Hash the raw entries instead of the lowercase-normalised ones, so a retry that differs only in letter case counts as a different request. | `entries: normalized,` → `entries: entryInputs,` | `pnpm --filter core exec vitest --run tests/property/idempotency.property.ts -t "Property 2"` | *replaying a completed postTransaction N times changes nothing and returns the same response*: `DuplicateKeyError: Idempotency key already claimed with a different payload`  | 2026-11-22 |
| ledger-core | 3. Replay in any order with duplicates yields the same balances | `ledger/idempotency.ts` | Always treat the key as newly claimed, so a duplicate runs again. | `if (claimed.length > 0) return { claimed: true };` → `if (claimed.length >= 0) …` | `pnpm --filter core exec vitest --run tests/property/idempotency.property.ts -t "Property 3"` | *matches a reference ledger that applies each distinct key exactly once, in order*: `AssertionError: expected { …(2) } to deeply equal { …(2) }` (the duplicate returned new `entryIds`)  | 2026-11-22 |
| ledger-core | 4a. Total refunded per payment never exceeds total captured (cap check only) | `ledger/refund.ts` | Loosen the cap check to twice what is left. The allocation guard still stops the over-refund, so nothing leaks. | `if (amount > remaining) throw new RefundCapExceededError(amount, remaining);` → `if (amount > 2n * remaining) throw …` | `pnpm --filter core exec vitest --run tests/property/refundCap.property.ts -t "Property 4"` | *holds after every refund attempt, accepted or rejected*: `AssertionError: expected RefundAllocationError: Cannot allocate re… { …(3) } to be an instance of RefundCapExceededError`. The ledger invariant held; the error check caught the break (see note 1). Re-run after the cap moved to net movement (review fix core 6). | 2026-11-23 |
| ledger-core | 4b. Same property, money actually leaks | `ledger/refund.ts` | Read the payment's net movement from captures only, ignoring earlier refunds. Both the cap and the allocation then think nothing was refunded, and the over-refund posts. | `inArray(transactions.kind, ['capture', 'refund'])))` + `.groupBy(entries.accountId);` (in `outstandingByAccount`) → `inArray(transactions.kind, ['capture'])))` | `pnpm --filter core exec vitest --run tests/property/refundCap.property.ts -t "Property 4"` | *holds after every refund attempt, accepted or rejected*: `AssertionError: attempt 1 (refund 1, remaining 0, accepted): ledger shows refunded 2 > captured 1 for payment …` (see note 1). Re-run after review fix core 6. | 2026-11-23 |
| ledger-core | 5. Exact remaining amount accepted, one unit over rejected | `ledger/refund.ts` | Off by one: reject a refund of exactly the remaining amount. | `if (amount > remaining) throw` → `if (amount >= remaining) throw` | `pnpm --filter core exec vitest --run tests/property/refundCap.property.ts -t "Property 5"` | *at the same ledger state, refund(R + 1) is rejected and refund(R) is accepted*: `RefundCapExceededError: Refund of 1 exceeds remaining refundable amount 1`  | 2026-11-22 |
| ledger-core | 6. Crash at any step leaves the ledger fully committed or fully absent | `ledger/postTransaction.ts` | Swallow a failure of the entries insert, so the transaction commits without entries. | `await tx.insert(entries).values(rows);` → `…values(rows).catch(() => {});` | `pnpm --filter core exec vitest --run tests/property/atomicity.property.ts -t "Property 6"` | *is all-or-nothing at every crash point, and a retry completes exactly once*: `AssertionError: before statement 4 (^insert into "entries"): expected null to be an instance of SimulatedCrash`  | 2026-11-22 |
| webhooks-outbox | 1. A replayed old timestamp is always rejected | `webhooks/verify.ts` | Skip the stale-timestamp check. | `if (nowS - ts > tolerance) return` → `if (false && nowS - ts > tolerance) return` | `pnpm --filter core exec vitest --run tests/property/staleTimestamp.property.ts -t "Property 1"` | *a correctly signed stale delivery is 401 and writes nothing; the same body signed now is not 401*: `AssertionError: expected { status: 200, …(1) } to deeply equal { status: 401, …(1) }`  | 2026-11-22 |
| webhooks-outbox | 2. Delivery order and duplicates do not change the outcome | `webhooks/apply.ts` | Let `payment.pending` overwrite any status, including `captured`. | `if (state.status === null) {` → `if (true) {` | `pnpm --filter core exec vitest --run tests/property/webhookOrder.property.ts -t "Property 2"` | *any permutation with duplicates ends where one in-order delivery of each event ends*: `AssertionError: expected { clearing: 1n, revenue: -1n, …(4) } to deeply equal …` (`paymentStates`: expected `"captured"`, got `"pending"`)  | 2026-11-22 |
| webhooks-outbox | 3. The outbox never loses an event across crashes | `outbox/worker.ts` | Skip the lease check in the claim query. | `or(isNull(outboxMessages.leaseUntil), lte(outboxMessages.leaseUntil, claimNow)),` → ``sql`true`,`` | `pnpm --filter core exec vitest --run tests/property/outboxDurability.property.ts -t "Property 3"` | *every committed ledger change ends with exactly one message, sent or visibly dead*: `AssertionError: claimed message … while its lease ran until 2027-01-15T08:02:00.001Z: expected false to be true`  | 2026-11-22 |
| poltergeist-engine | 1. Same seed gives the same storm and the same report | `poltergeist/storm.ts` | Draw the replay age from `Math.random` instead of the seeded PRNG. | `const age = rng.int(MIN_REPLAY_AGE_S, MAX_REPLAY_AGE_S);` → `const age = MIN_REPLAY_AGE_S + Math.floor(Math.random() * (MAX_REPLAY_AGE_S - MIN_REPLAY_AGE_S + 1));` | `pnpm --filter core exec vitest --run tests/property/stormDeterminism.property.ts -t "Property 1"` | *generates identical storms and byte-identical reports on fresh SUT instances*: `AssertionError: expected { generator: 1, seed: +0, …(6) } to deeply equal …` (`seconds`: 381685 vs 192980)  | 2026-11-22 |
| poltergeist-engine | 2. Ossuary never drifts | `poltergeist/sut.ts` | Give every payout request a fresh idempotency key in the Ossuary adapter. | `idempotencyKey: key.toLowerCase(),` → `idempotencyKey: globalThis.crypto.randomUUID(),` | `pnpm --filter core exec vitest --run tests/property/ossuaryZeroDrift.property.ts -t "Property 2"` | *has zero drift on every account, for any seed and any storm size up to 2,000*: `AssertionError: expected [ { account: 'pot', …(1) }, …(4) ] to deeply equal []` (pot drift 7917913560)  | 2026-11-22 |
| poltergeist-engine | 3. The twin visibly loses money, and the report names the fault | `poltergeist/drift.ts` | Measure drift against the snapshot itself, so it is always zero. | `const drift = r.expected - r.reported;` → `const drift = r.reported - r.reported;` | `pnpm --filter core exec vitest --run tests/property/twinDrifts.property.ts -t "Property 3"` | *drifts, attributes every cent to a catalog fault, and its counterexample replays*: `AssertionError: expected false to be true` (line 47: some account has non-zero drift)  | 2026-11-22 |
| poltergeist-engine | 4. Every blocked ghost maps to a fault in the catalog | `poltergeist/report.ts` | Put every ghost in `blocked`, dropping the zero-delta check. | `if (isZero(g.delta)) {` → `if (true) {` | `pnpm --filter core exec vitest --run tests/property/blockedGhosts.property.ts -t "Property 4"` | *blocked ghosts carry their storm ghost's fault id and epitaph, and blocked/drifted partition the ghosts*: `AssertionError: expected [ { ghostId: 'u0002', …(3) } ] to have a length of +0 but got 1`  | 2026-11-22 |

Every row failed on its first counterexample, after 1 to 6 runs. Property 4 has two rows (4a and 4b), so the table has
14 runs for 13 properties.

## Notes

1. **Property 4 (refund cap).** Three things stand between a refund request and an over-refund: the cap check in
   `refundOnTx`, `allocateRefund` (which throws when the payment's outstanding legs cannot absorb the amount), and the
   normal-balance check in `postTransaction` for accounts without overdraft. The property now checks the money invariant
   first, from ledger entries only, after every attempt, accepted or rejected: total refunded for the payment is at most
   total captured, and every no-overdraft account is still on its normal side (asset ≥ 0, revenue ≤ 0). Only then does it
   check the outcome: the `RefundCapExceededError` with the right `requested` and `remaining`, and no rows written. Each
   account's `allowOverdraft` flag is generated, shrinking toward `true`, so some runs have only the cap protecting the
   payment.
   - **4a** (cap check broken): the ledger invariant held because `allocateRefund` threw. The error-class check failed.
   - **4b** (cap check and allocation guard broken together): the second refund of 1 on a capture of 1 posted. The property
     failed on the ledger check, `refunded 2 > captured 1`, with all four accounts allowing overdraft. With overdraft off,
     the normal-balance check would have rejected that post, which is why the flags are generated.
   - 4b changes two lines in one file, so it ran through `.run/mutate-multi.sh` (gitignored), which is `mutate.sh` with
     several replacements, each required to match exactly once. The restore checks were the same and passed.
2. **Apps and power.** The app and power properties are not part of this table. Their breaks are recorded in
   `.kiro/specs/the-tontine/tasks.md` ("Mutation log"), `.kiro/specs/haunted-tip-jar/tasks.md` and each
   `power/mcp/tests/property/*.ts` header.
