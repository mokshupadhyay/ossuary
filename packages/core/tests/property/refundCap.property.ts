import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RefundCapExceededError } from '../../src/errors/index.js';
import { postTransaction } from '../../src/ledger/postTransaction.js';
import { refund } from '../../src/ledger/refund.js';
import {
  RUNS,
  captureEntries,
  captureTransactionArb,
  capturedTotal,
  createPropertyDb,
  positiveSumForPayment,
  refundArb,
  runConfig,
  seedAccounts,
  tableCounts,
  type AccountSpec,
  type CaptureShape,
  type PropertyDb,
} from '../helpers/arbitraries.js';

// Normal-balance rules stay on by default: the refund must reverse within what each account still
// holds. Property 4 also turns overdraft on per account, so the refund cap is the only guard left.
const DEBIT_SIDE: readonly AccountSpec[] = [
  { type: 'asset', allowOverdraft: false },
  { type: 'asset', allowOverdraft: false },
];
const CREDIT_SIDE: readonly AccountSpec[] = [
  { type: 'revenue', allowOverdraft: false },
  { type: 'revenue', allowOverdraft: false },
];

let pdb: PropertyDb;
beforeAll(async () => {
  pdb = await createPropertyDb();
});
afterAll(async () => {
  await pdb.handle.close();
});

/** Seeds fresh accounts and posts the captures under one new payment id. */
async function setupPayment(captures: readonly CaptureShape[]): Promise<string> {
  return (await setupPaymentWith(captures, DEBIT_SIDE, CREDIT_SIDE)).paymentId;
}

/** As setupPayment, with the account specs given; also returns the accounts. */
async function setupPaymentWith(
  captures: readonly CaptureShape[],
  debitSide: readonly AccountSpec[],
  creditSide: readonly AccountSpec[],
): Promise<{ paymentId: string; accounts: { id: string; spec: AccountSpec }[] }> {
  const debitIds = await seedAccounts(pdb.db, debitSide);
  const creditIds = await seedAccounts(pdb.db, creditSide);
  const accounts = [
    ...debitIds.map((id, i) => ({ id, spec: debitSide[i]! })),
    ...creditIds.map((id, i) => ({ id, spec: creditSide[i]! })),
  ];
  const paymentId = randomUUID();
  for (const c of captures) {
    await postTransaction(pdb.db, {
      idempotencyKey: randomUUID(),
      kind: 'capture',
      paymentId,
      entries: captureEntries(c, debitIds, creditIds),
    });
  }
  return { paymentId, accounts };
}

const settle = <T>(p: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

/** Asserts a rejected refund was a cap rejection with these fields and wrote nothing. */
async function expectCapRejection(
  paymentId: string,
  amount: bigint,
  remaining: bigint,
): Promise<void> {
  const before = await tableCounts(pdb.db);
  const result = await settle(refund(pdb.db, { idempotencyKey: randomUUID(), paymentId, amount }));
  expect(result.ok).toBe(false);
  const error = (result as { error: unknown }).error;
  expect(error).toBeInstanceOf(RefundCapExceededError);
  expect((error as RefundCapExceededError).requested).toBe(amount);
  expect((error as RefundCapExceededError).remaining).toBe(remaining);
  // No transaction, no entries, and no idempotency record (the key stays unclaimed).
  expect(await tableCounts(pdb.db)).toEqual(before);
}

/** allowOverdraft flag that shrinks toward `true`. */
const overdraftArb = fc.boolean().map((b) => !b);

/** Current balance of one account: the sum of its entries. */
async function accountBalance(accountId: string): Promise<bigint> {
  const r = await pdb.db.execute(
    sql`select coalesce(sum(amount), 0)::text as v from entries where account_id = ${accountId}`,
  );
  return BigInt(String(r.rows[0]!['v']));
}

/**
 * The money invariant, read only from the ledger (never from refund's return value
 * or error): refunded <= captured for the payment, and every account that forbids
 * overdraft is still on its normal side (asset >= 0, revenue <= 0).
 */
async function expectLedgerInvariant(
  paymentId: string,
  accounts: readonly { id: string; spec: AccountSpec }[],
  context: string,
): Promise<{ dbCaptured: bigint; dbRefunded: bigint }> {
  const dbCaptured = await positiveSumForPayment(pdb.db, paymentId, 'capture');
  const dbRefunded = await positiveSumForPayment(pdb.db, paymentId, 'refund');
  expect(
    dbRefunded <= dbCaptured,
    `${context}: ledger shows refunded ${dbRefunded} > captured ${dbCaptured} for payment ${paymentId}`,
  ).toBe(true);
  for (const { id, spec } of accounts) {
    if (spec.allowOverdraft) continue;
    const balance = await accountBalance(id);
    const ok = spec.type === 'asset' ? balance >= 0n : balance <= 0n;
    expect(ok, `${context}: ${spec.type} account ${id} (no overdraft) has balance ${balance}`).toBe(
      true,
    );
  }
  return { dbCaptured, dbRefunded };
}

// Feature: ledger-core, Property 4: Total refunded per payment never exceeds total captured
// Validates: Requirements 5.7, 9.3d
describe('Property 4: total refunded per payment never exceeds total captured', () => {
  it('holds after every refund attempt, accepted or rejected', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(captureTransactionArb(5000n), { minLength: 1, maxLength: 2 }),
        fc.array(refundArb(3000n), { maxLength: 20, size: 'max' }),
        // Per-account overdraft flags. With overdraft allowed, the normal-balance check in
        // postTransaction cannot stop an over-refund, so only the refund cap protects the payment.
        // Flags shrink toward `true`, so a counterexample is reported in that weakest setting.
        fc.tuple(overdraftArb, overdraftArb, overdraftArb, overdraftArb),
        async (captures, attempts, overdraft) => {
          const debitSide = DEBIT_SIDE.map((s, i) => ({ ...s, allowOverdraft: overdraft[i]! }));
          const creditSide = CREDIT_SIDE.map((s, i) => ({ ...s, allowOverdraft: overdraft[i + 2]! }));
          const { paymentId, accounts } = await setupPaymentWith(captures, debitSide, creditSide);
          const captured = captures.reduce((s, c) => s + capturedTotal(c), 0n);
          let refunded = 0n; // reference model

          for (const [i, amount] of attempts.entries()) {
            const remaining = captured - refunded;
            const before = await tableCounts(pdb.db);
            const result = await settle(
              refund(pdb.db, { idempotencyKey: randomUUID(), paymentId, amount }),
            );

            // 1. The money invariant from ledger entries, before looking at the outcome.
            const { dbCaptured, dbRefunded } = await expectLedgerInvariant(
              paymentId,
              accounts,
              `attempt ${i} (refund ${amount}, remaining ${remaining}, ${result.ok ? 'accepted' : 'rejected'})`,
            );

            // 2. The outcome: accepted within the cap, otherwise a cap rejection that wrote nothing.
            if (amount <= remaining) {
              if (!result.ok) throw result.error;
              refunded += amount;
            } else {
              expect(result.ok).toBe(false);
              const error = (result as { error: unknown }).error;
              expect(error).toBeInstanceOf(RefundCapExceededError);
              expect((error as RefundCapExceededError).requested).toBe(amount);
              expect((error as RefundCapExceededError).remaining).toBe(remaining);
              // No transaction, no entries, and no idempotency record (the key stays unclaimed).
              expect(await tableCounts(pdb.db)).toEqual(before);
            }

            // 3. The ledger agrees with the model, so acceptance is neither too strict nor too loose.
            expect(dbCaptured).toBe(captured);
            expect(dbRefunded).toBe(refunded);
          }
        },
      ),
      runConfig(RUNS.refundCap),
    );
  });
});

// Feature: ledger-core, Property 5: Boundary - exact remaining amount accepted, one unit over rejected
// Validates: Requirements 5.8, 5.3
describe('Property 5: exact remaining amount accepted, one unit over rejected', () => {
  it('at the same ledger state, refund(R + 1) is rejected and refund(R) is accepted', async () => {
    await fc.assert(
      fc.asyncProperty(
        // Totals beyond 2^53 so the R + 1 boundary is checked where Number would round.
        fc.array(captureTransactionArb(2n ** 55n), { minLength: 1, maxLength: 2 }),
        // Prior refunds as percentages of what is left at that moment, so they always fit.
        fc.array(fc.integer({ min: 1, max: 100 }), { maxLength: 5 }),
        fc.boolean(), // also refund whatever is left first, to force R = 0
        async (captures, priorPercents, exhaust) => {
          const paymentId = await setupPayment(captures);
          const captured = captures.reduce((s, c) => s + capturedTotal(c), 0n);
          let refunded = 0n;

          const prior = async (amount: bigint) => {
            await refund(pdb.db, { idempotencyKey: randomUUID(), paymentId, amount });
            refunded += amount;
          };
          for (const pct of priorPercents) {
            const left = captured - refunded;
            if (left === 0n) break;
            const amount = (left * BigInt(pct)) / 100n;
            await prior(amount > 0n ? amount : 1n);
          }
          if (exhaust && captured - refunded > 0n) await prior(captured - refunded);

          const R = captured - refunded;
          const dbR =
            (await positiveSumForPayment(pdb.db, paymentId, 'capture')) -
            (await positiveSumForPayment(pdb.db, paymentId, 'refund'));
          expect(dbR).toBe(R);

          if (R > 0n) {
            // Same state for both calls: the rejection writes nothing, so R is still remaining.
            await expectCapRejection(paymentId, R + 1n, R);
            const before = await tableCounts(pdb.db);
            await refund(pdb.db, { idempotencyKey: randomUUID(), paymentId, amount: R });
            const after = await tableCounts(pdb.db);
            expect(after.transactions - before.transactions).toBe(1n);
            expect(after.idempotencyRecords - before.idempotencyRecords).toBe(1n);
            expect(await positiveSumForPayment(pdb.db, paymentId, 'refund')).toBe(captured);
          }

          // Fully refunded: even the smallest unit is rejected.
          await expectCapRejection(paymentId, 1n, 0n);
        },
      ),
      runConfig(RUNS.refundBoundary),
    );
  });
});
