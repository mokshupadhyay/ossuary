---
title: "A double-tap that netted to zero: what a fault storm showed about measuring payment bugs"
tags: kiro, testing, payments, typescript
canonical_url: TODO(author)
---

*This post was written as part of the Kiroween 2026 hackathon. The project, Ossuary, is open source:
https://github.com/mokshupadhyay/ossuary. `TODO(author): add the Devpost link.`*

Ossuary is a skeleton for payment code: a double-entry ledger, idempotency keys, signed webhooks and an outbox. To check
that it holds up, the project includes a **poltergeist**, a seeded storm of the faults real payment rails produce:
duplicate deliveries, replayed timestamps, out-of-order events, refunds before captures, concurrent double-taps, crashes
between steps, refunds racing payouts, and late deliveries after a refund. The same storm runs against Ossuary and against
**Vibe Pay**, a 185-line backend a coding agent wrote from one paragraph of prompt and nobody edited since.

A **drift meter** then compares each system's balances with what they should be. The first version reported drift as a
single signed number per fault. That number turned out to hide one of the worst bugs in the storm.

## The row that said zero

With seed 7 and 200 events, the command-line run prints this line for Vibe Pay (`pnpm poltergeist --seed 7 --events 200 --target twin`):

```
  double-tap                7 ghosts     0 blocked     7 drifted  drift 0.000000 USDC
```

Seven double-tapped payouts, none blocked, all seven drifted, and a drift of zero. Both statements are true at once.

Vibe Pay's payout handler ignores the idempotency key, so a second tap on "Pay" pays the member again. The pot loses the
amount and the member gains the same amount. The meter added the per-account drifts together: minus X on the pot,
plus X on the member, total 0. The money did not vanish. It moved to someone who was not owed it.

A reader scanning the table sees "drifted, 0.00" and moves on. For a savings circle, that row is the one where a member
walked away with someone else's share.

## The fix: report both sides

The report already carried drift per account, so no engine change was needed. The apps now show two columns per fault:
**money lost** (the sum of accounts that ended up short) and **money conjured** (the sum of accounts that ended up with
too much). In the browser, with seed 7 and 200 events (the apps make sure every fault type appears at least once, so the
counts differ a little from the command line):

| Fault | Ghosts | Vibe Pay drifted | Lost (USDC) | Conjured (USDC) |
|---|---|---|---|---|
| Concurrent double-tap | 8 | 8 | 2,487.332129 | 2,487.332129 |

Net: 0. Money in the wrong place: 4,974.664258 USDC.

The total tells the same story. Vibe Pay's net drift for the whole storm is 5,871.276351 USDC, but it lost 8,652.746803
and conjured 2,781.470452. Four members were paid twice. Ossuary shows 0.00 in every column.
A later change made that sum the headline: the report gained a `gross` figure (lost plus conjured), and both apps now
lead with Vibe Pay drift 11,434.22 USDC, with the net shown beside it.

## Making sure the fix is tested

A component test now asserts that a row with drifted ghosts never reads as zero
(`apps/the-tontine/tests/component/faultTable.test.tsx`). Its fixture is a single double-tap that nets out, with
32.687968 USDC lost and 32.687968 conjured. The test failed 3 times out of 3 against the old table and passes against the new one.

The same habit runs through the core. Each of its 13 fast-check properties was run against one deliberate break, and
each one failed, which shows the test can catch something (`docs/MUTATION_EVIDENCE.md`). One break was *not* caught, and
that is written down too: removing only the webhook inbox dedupe leaves Ossuary at zero drift, because three other
defences still stop the duplicate. The zero-drift property's file header explains why.

## What carries over to other projects

- **A signed total can cancel itself out.** Any reconciliation that sums signed differences can net a real error to zero.
  Report the absolute damage next to the net figure: what went missing and what appeared from nowhere.
- **Name the fault, not just the number.** Every ghost in the storm belongs to a fault in a catalog, so "drift 5,871"
  comes with "duplicate delivery, refund racing a payout, late delivery after a refund" and the deliveries behind each.
- **The vibe-coded version was safer than expected, in places.** Vibe Pay used Postgres `numeric` and single-statement
  atomic writes. Its losses came from missing signature checks, missing payout idempotency and its refund handling.
  The storm found that; a code review guessing at "float bugs" would have looked in the wrong place.

## Try it

Both apps run Postgres in the browser tab, with no server:
[The Tontine](https://ossuary-the-tontine.vercel.app) and [Haunted Tip Jar](https://ossuary-haunted-tip-jar.vercel.app).
Click **Summon the Poltergeist** with seed 7 and 200 events, and look for the Concurrent double-tap row.

From a clone: `pnpm install`, then `pnpm poltergeist --seed 7 --events 2000 --target twin` (drift 120,581.698802 USDC
gross: 88,043.008732 lost plus 32,538.690070 conjured, net 55,504.318662) and `--target ossuary` (0.000000).

`TODO(author): one closing sentence in your own voice, and the dev.to cover image (docs/img/tontine-storm-desktop.png works).`
