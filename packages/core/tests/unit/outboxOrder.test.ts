import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/client.js';
import { createAccount } from '../../src/ledger/accounts.js';
import { runOutboxOnce, type OutboxMessageToSend } from '../../src/outbox/worker.js';
import { createWebhookHandler } from '../../src/webhooks/handler.js';
import { signWebhook } from '../../src/webhooks/verify.js';
import { createTestDb, type TestDbHandle } from '../helpers/createTestDb.js';

/*
 * Review finding core 5: a refund parked before its capture is applied in the
 * capture's transaction, so both outbox messages had the same next_attempt_at
 * and were ordered by random UUID: payment.refunded could be delivered before
 * payment.captured. Messages for one payment must go out in creation order.
 */

const SECRET = 'outbox-order-secret-0123456789abcdef-XYZ';
const NOW_S = 1_800_000_000;

let handle: TestDbHandle;
let db: Db;
beforeAll(async () => {
  handle = await createTestDb();
  db = handle.db as unknown as Db;
});
afterAll(async () => {
  await handle.close();
});

async function rig() {
  let now = NOW_S * 1000;
  const clock = { now: () => now, advance: (ms: number) => (now += ms) };
  const clearing = randomUUID();
  const revenue = randomUUID();
  await createAccount(db, { accountId: clearing, name: 'Clearing', type: 'asset', allowOverdraft: true });
  await createAccount(db, { accountId: revenue, name: 'Revenue', type: 'revenue' });
  const handler = await createWebhookHandler(db, { secret: SECRET, asset: 'USDC', clearingAccountId: clearing, revenueAccountId: revenue, clock });
  const send = async (body: Record<string, unknown>) => {
    const raw = JSON.stringify({ asset: 'USDC', ...body });
    const ts = Math.floor(clock.now() / 1000);
    const res = await handler({ rawBody: raw, headers: { 'ossuary-timestamp': String(ts), 'ossuary-signature': signWebhook(SECRET, ts, raw) } });
    expect(res.status).toBe(200);
  };
  return { clock, send };
}

/** Drains the outbox, recording delivery order per payment. `fail` decides whether a send throws. */
async function drain(clock: { now(): number; advance(ms: number): void }, fail: (m: OutboxMessageToSend) => boolean = () => false) {
  const order = new Map<string, string[]>();
  for (let round = 0; round < 50; round++) {
    const r = await runOutboxOnce(db, {
      clock,
      baseDelayMs: 1,
      sender: async (m) => {
        if (fail(m)) throw new Error('receiver down');
        order.set(m.payload.paymentId, [...(order.get(m.payload.paymentId) ?? []), m.topic]);
      },
    });
    if (r.claimed === 0) clock.advance(10_000);
    if (r.claimed === 0 && r.sent === 0 && round > 5) break;
  }
  return order;
}

describe('outbox delivery order per payment', () => {
  it('never delivers payment.refunded before payment.captured for a parked refund, over many payments', async () => {
    const { clock, send } = await rig();
    const payments = Array.from({ length: 60 }, () => randomUUID());
    for (const p of payments) await send({ id: `r_${p}`, type: 'payment.refunded', paymentId: p, amount: '10' });
    for (const p of payments) await send({ id: `c_${p}`, type: 'payment.captured', paymentId: p, amount: '100' });
    const order = await drain(clock);
    for (const p of payments) expect(order.get(p), p).toEqual(['payment.captured', 'payment.refunded']);
  });

  it('holds a later message for a payment while an earlier one is still being retried', async () => {
    const { clock, send } = await rig();
    const p = randomUUID();
    await send({ id: `c_${p}`, type: 'payment.captured', paymentId: p, amount: '100' });
    await send({ id: `r_${p}`, type: 'payment.refunded', paymentId: p, amount: '10' });
    let failures = 3;
    const order = await drain(clock, (m) => m.topic === 'payment.captured' && failures-- > 0);
    expect(order.get(p)).toEqual(['payment.captured', 'payment.refunded']);
  });
});
