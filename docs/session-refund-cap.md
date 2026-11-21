# Session instructions: make the refund-cap property catch a real leak

Work only inside this repository. Follow `.kiro/steering`. Do not commit. Do not weaken any money rule or change behaviour of
the shipped code: this session strengthens the TEST, and records evidence.

## Problem
`docs/MUTATION_EVIDENCE.md`, note 1: with the cap check in `packages/core/src/ledger/refund.ts` broken (`const remaining =
captured;`), Property 4 still fails only because the thrown error class differs. A second guard (`allocateRefund`) still stops
the over-refund, so the property is not showing money leaking. A reviewer can read that as a weak property.

## Work
1. Read `packages/core/tests/property/refundCap.property.ts`, `ledger/refund.ts`, and the allocation guard.
2. Strengthen Property 4 so that it asserts the money invariant itself, independent of error classes: after every refund attempt,
   accepted or rejected, total refunded per payment computed from the ledger entries (not from the return value) is never above
   total captured for that payment, and no account balance goes negative where the model forbids it. Keep the existing error
   assertions as additional checks.
3. Prove it with TWO deliberate breaks, one at a time, restoring after each (back up the file, `cmp -s` and
   `git diff --quiet -- packages/core/src` after restore, never leave a break in place):
   a. the existing break: `const remaining = captured;` in refund.ts. Record the new failure message.
   b. BOTH guards broken together (the cap check and the allocation guard), so an over-refund actually posts. The property must
      fail by reporting refunded > captured computed from ledger entries. This is the leak case.
   If (b) cannot be made to fail, say so and explain exactly why; do not claim it.
4. Update `docs/MUTATION_EVIDENCE.md`: replace row 4 and note 1 with the new evidence (both breaks, commands, failure text,
   date 2026-11-22). Remove the sentence saying the break does not show money leaking only if (b) now shows it.
5. Update `.kiro/specs/ledger-core/tasks.md` mutation log and the README property table if they reference this property.

## Final
Run `pnpm --filter core test` and report counts, files changed, and anything you could not do.
