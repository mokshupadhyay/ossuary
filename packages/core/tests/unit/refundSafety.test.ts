import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/client.js';
import {
  InvalidFieldError,
  LedgerError,
  NormalBalanceViolationError,
  PaymentNotFoundError,
  RefundAllocationError,
  RefundCapExceededError,
} from '../../src/errors/index.js';
import { createAccount } from '../../src/ledger/accounts.js';
import { balance } from '../../src/ledger/balance.js';
import { postTransaction } from '../../src/ledger/postTransaction.js';
import { allocateRefund, refund } from '../../src/ledger/refund.js';
import { idempotencyRecords, outboxMessages, paymentStates, transactions, webhookEvents } from '../../src/schema/index.js';
import { refundRejectionReason } from '../../src/webhooks/apply.js';
import { createWebhookHandler } from '../../src/webhooks/handler.js';
import { ledgerKeyFor } from '../../src/webhooks/keys.js';
import { signWebhook } from '../../src/webhooks/verify.js';
import { createTestDb, type TestDbHandle } from '../helpers/createTestDb.js';

/*
 * Regression tests for the independent core review (docs/session-review-fixes.md,
 * core findings 2, 3, 6, 7 and 9). Each failed on the code before its fix.
 */

const SECRET = 'refund-safety-secret-0123456789abcdef-XYZ';
const NOW_S = 1_800_000_000;
const clock = { now: () => NOW_S * 1000 };

let handle: TestDbHandle;
let db: Db;
beforeAll(async () => {
  handle = await createTestDb();
  db = handle.db as unknown as Db;
});
afterAll(async () => {
  await handle.close();
});

async function fixture() {
  const clearing = randomUUID();
  const pot = randomUUID();
  const wallet = randomUUID();
  await createAccount(db, { accountId: clearing, name: 'Clearing', type: 'asset', allowOverdraft: true });
  await createAccount(db, { accountId: pot, name: 'Pot', type: 'revenue' });
  await createAccount(db, { accountId: wallet, name: 'Wallet', type: 'liability' });
  const handler = await createWebhookHandler(db, {
    secret: SECRET,
    asset: 'USDC',
    clearingAccountId: clearing,
    revenueAccountId: pot,
    clock,
  });
  const send = (body: Record<string, unknown>) => {
    const raw = JSON.stringify({ asset: 'USDC', ...body });
    return handler({
      rawBody: raw,
      headers: { 'ossuary-timestamp': String(NOW_S), 'ossuary-signature': signWebhook(SECRET, NOW_S, raw) },
    });
  };
  const payOut = (amount: bigint) =>
    postTransaction(db, {
      idempotencyKey: randomUUID(),
      kind: 'transfer',
      entries: [
        { accountId: pot, amount },
        { accountId: wallet, amount: -amount },
      ],
    });
  return { clearing, pot, wallet, send, payOut };
}

const inbox = async (id: string) => (await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, id)))[0];
const outboxFor = (id: string) => db.select().from(outboxMessages).where(eq(outboxMessages.eventId, id));
const stateOf = async (p: string) => (await db.select().from(paymentStates).where(eq(paymentStates.paymentId, p)))[0];

describe('core 2: a refund webhook after the pot was paid out', () => {
  it('is recorded as rejected with a clear reason and answered 200, never 500; no money moves', async () => {
    const f = await fixture();
    const p = randomUUID();
    expect((await f.send({ id: `cap_${p}`, type: 'payment.captured', paymentId: p, amount: '100' })).status).toBe(200);
    await f.payOut(100n);
    const before = { pot: await balance(db, f.pot), clearing: await balance(db, f.clearing), wallet: await balance(db, f.wallet) };

    const id = `ref_${p}`;
    const res = await f.send({ id, type: 'payment.refunded', paymentId: p, amount: '40' });
    expect(res).toEqual({ status: 200, body: { ok: true, outcome: 'rejected' } });
    const row = await inbox(id);
    expect(row).toMatchObject({ status: 'rejected', ledgerTransactionId: null });
    expect(row?.rejectionReason).toBe(`refund would take account ${f.pot} past its normal balance (40); the funds were already moved out`);
    expect(await outboxFor(id)).toHaveLength(0);
    expect(await db.select().from(idempotencyRecords).where(eq(idempotencyRecords.key, ledgerKeyFor(id)))).toHaveLength(0);
    expect({ pot: await balance(db, f.pot), clearing: await balance(db, f.clearing), wallet: await balance(db, f.wallet) }).toEqual(before);
    expect((await stateOf(p))?.status).toBe('captured');

    // The rail's retry is a duplicate, not another 500.
    expect(await f.send({ id, type: 'payment.refunded', paymentId: p, amount: '40' })).toEqual({
      status: 200,
      body: { ok: true, outcome: 'duplicate' },
    });
  });

  it('a partial payout still lets a refund that fits through', async () => {
    const f = await fixture();
    const p = randomUUID();
    await f.send({ id: `cap_${p}`, type: 'payment.captured', paymentId: p, amount: '100' });
    await f.payOut(50n);
    expect((await f.send({ id: `ref_${p}`, type: 'payment.refunded', paymentId: p, amount: '50' })).body.outcome).toBe('applied');
    expect(await balance(db, f.pot)).toBe(0n);
    const late = await f.send({ id: `ref2_${p}`, type: 'payment.refunded', paymentId: p, amount: '1' });
    expect(late).toEqual({ status: 200, body: { ok: true, outcome: 'rejected' } });
  });
});

describe('core 3: postTransaction cannot post a refund around the cap', () => {
  it("rejects kind 'refund' and writes nothing", async () => {
    const f = await fixture();
    const p = randomUUID();
    const capture = (paymentId: string, amount: bigint) =>
      postTransaction(db, {
        idempotencyKey: randomUUID(),
        kind: 'capture',
        paymentId,
        entries: [
          { accountId: f.clearing, amount },
          { accountId: f.pot, amount: -amount },
        ],
      });
    await capture(p, 100n);
    await capture(randomUUID(), 10_000n); // funds the pot, so only the cap could stop an over-refund
    const txsBefore = (await db.select().from(transactions)).length;
    const attempt = postTransaction(db, {
      idempotencyKey: randomUUID(),
      // @ts-expect-error refunds are not a postTransaction kind; they go through refund()
      kind: 'refund',
      paymentId: p,
      entries: [
        { accountId: f.pot, amount: 500n },
        { accountId: f.clearing, amount: -500n },
      ],
    });
    await expect(attempt).rejects.toBeInstanceOf(InvalidFieldError);
    await expect(attempt).rejects.toMatchObject({ field: 'kind' });
    expect((await db.select().from(transactions)).length).toBe(txsBefore);
    // refund() still works, under the cap.
    await expect(refund(db, { idempotencyKey: randomUUID(), paymentId: p, amount: 101n })).rejects.toBeInstanceOf(
      RefundCapExceededError,
    );
    await refund(db, { idempotencyKey: randomUUID(), paymentId: p, amount: 100n });
  });
});

describe('core 6: the refund cap comes from net movement, and every refund failure is typed', () => {
  it('self-cancelling capture legs do not raise the cap', async () => {
    const f = await fixture();
    const other = randomUUID();
    await createAccount(db, { accountId: other, name: 'Other', type: 'asset' });
    const p = randomUUID();
    await postTransaction(db, {
      idempotencyKey: randomUUID(),
      kind: 'capture',
      paymentId: p,
      entries: [
        { accountId: f.clearing, amount: 100n },
        { accountId: f.pot, amount: -100n },
        { accountId: other, amount: 50n },
        { accountId: other, amount: -50n },
      ],
    });
    const over = refund(db, { idempotencyKey: randomUUID(), paymentId: p, amount: 150n });
    await expect(over).rejects.toBeInstanceOf(RefundCapExceededError);
    await expect(over).rejects.toMatchObject({ requested: 150n, remaining: 100n });
    await refund(db, { idempotencyKey: randomUUID(), paymentId: p, amount: 100n });
    expect(await balance(db, other)).toBe(0n);
  });

  it('allocateRefund throws a typed RefundAllocationError, not a plain Error', () => {
    const run = () => allocateRefund(new Map([['a', 10n], ['b', -10n]]), 11n);
    expect(run).toThrow(RefundAllocationError);
    expect(run).toThrow(LedgerError);
  });

  it('the webhook path names a reason for every typed refund failure and none for other errors', () => {
    expect(refundRejectionReason(new RefundCapExceededError(5n, 3n))).toBe('refund exceeds remaining 3');
    expect(refundRejectionReason(new NormalBalanceViolationError('acct', 7n))).toBe(
      'refund would take account acct past its normal balance (7); the funds were already moved out',
    );
    expect(refundRejectionReason(new RefundAllocationError(9n, 2n, 'debit'))).toBe(
      'refund cannot be allocated: 2 of 9 not reversible on the debit side',
    );
    expect(refundRejectionReason(new PaymentNotFoundError('p'))).toBe('payment has no capture in the ledger');
    expect(refundRejectionReason(new Error('connection lost'))).toBeNull();
  });
});

describe('core 7: a refund webhook for a payment captured through the ledger API', () => {
  it('is rejected with a clear reason instead of parked forever', async () => {
    const f = await fixture();
    const p = randomUUID();
    await postTransaction(db, {
      idempotencyKey: randomUUID(),
      kind: 'capture',
      paymentId: p,
      entries: [
        { accountId: f.clearing, amount: 100n },
        { accountId: f.pot, amount: -100n },
      ],
    });
    const id = `ref_${p}`;
    expect(await f.send({ id, type: 'payment.refunded', paymentId: p, amount: '10' })).toEqual({
      status: 200,
      body: { ok: true, outcome: 'rejected' },
    });
    expect(await inbox(id)).toMatchObject({
      status: 'rejected',
      rejectionReason: 'payment was captured through the ledger API, not a webhook; refund it with refund()',
    });
    expect(await balance(db, f.clearing)).toBe(100n);
  });

  it('a refund for a payment with no capture anywhere is still parked', async () => {
    const f = await fixture();
    const p = randomUUID();
    expect((await f.send({ id: `ref_${p}`, type: 'payment.refunded', paymentId: p, amount: '10' })).body.outcome).toBe(
      'parked',
    );
  });
});

describe('core 9: partially_refunded', () => {
  it('a partial refund sets partially_refunded; refunding the rest sets refunded', async () => {
    const f = await fixture();
    const p = randomUUID();
    await f.send({ id: `cap_${p}`, type: 'payment.captured', paymentId: p, amount: '100' });
    await f.send({ id: `r1_${p}`, type: 'payment.refunded', paymentId: p, amount: '1' });
    expect((await stateOf(p))?.status).toBe('partially_refunded');
    await f.send({ id: `r2_${p}`, type: 'payment.refunded', paymentId: p, amount: '99' });
    expect((await stateOf(p))?.status).toBe('refunded');
  });

  it('parked refunds applied with their capture end in the state their total implies', async () => {
    const f = await fixture();
    const p = randomUUID();
    await f.send({ id: `r1_${p}`, type: 'payment.refunded', paymentId: p, amount: '30' });
    await f.send({ id: `cap_${p}`, type: 'payment.captured', paymentId: p, amount: '100' });
    expect((await stateOf(p))?.status).toBe('partially_refunded');
  });
});
