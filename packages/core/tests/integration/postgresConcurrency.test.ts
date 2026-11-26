import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { RefundCapExceededError } from '../../src/errors/index.js';
import { createAccount } from '../../src/ledger/accounts.js';
import { balance } from '../../src/ledger/balance.js';
import { hashPayload } from '../../src/ledger/hash.js';
import { claimOrReplay, completeKey } from '../../src/ledger/idempotency.js';
import { postTransaction } from '../../src/ledger/postTransaction.js';
import { refund } from '../../src/ledger/refund.js';
import * as schema from '../../src/schema/index.js';
import { createWebhookHandler } from '../../src/webhooks/handler.js';
import { signWebhook } from '../../src/webhooks/verify.js';

/*
 * Concurrency on a real Postgres server (review finding core 4).
 *
 * PGlite has one connection and runs transactions one at a time, so the rest of
 * the suite cannot show that two transactions racing on one key or one payment
 * are serialised by Postgres locks. This file can. It runs only when
 * DATABASE_URL is set, against a database it may write to: it applies the
 * migrations (idempotent) and creates fresh accounts and payments with random
 * ids. It never drops or truncates anything. Without DATABASE_URL every test
 * here is skipped.
 *
 * The gated tests hold transaction A open at a chosen point, start B on another
 * connection, check that B is still blocked after a pause, then let A commit.
 *
 *   DATABASE_URL=postgres://localhost:54329/ossuary_test pnpm --filter core exec vitest --run tests/integration
 */

const URL = process.env['DATABASE_URL'];
const BLOCK_CHECK_MS = 400;
const SECRET = 'pg-concurrency-secret-0123456789abcdef-XYZ';

const SKIP_MESSAGE = 'skipped: set DATABASE_URL to run the real-Postgres concurrency tests (PGlite cannot run them)';
if (!URL) {
  console.warn(`[postgresConcurrency] ${SKIP_MESSAGE}`);
  describe('real Postgres concurrency', () => it.skip(SKIP_MESSAGE, () => {}));
}

let pool: pg.Pool;
let db: Db;

const gate = () => {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
};
/** Resolves to 'blocked' if `p` has not settled within `ms`. */
const stillBlocked = (p: Promise<unknown>, ms = BLOCK_CHECK_MS) =>
  Promise.race([p.then(() => 'settled', () => 'settled'), new Promise((r) => setTimeout(() => r('blocked'), ms))]);

async function accounts() {
  const clearing = randomUUID();
  const revenue = randomUUID();
  const wallet = randomUUID();
  await createAccount(db, { accountId: clearing, name: 'pg clearing', type: 'asset', allowOverdraft: true });
  await createAccount(db, { accountId: revenue, name: 'pg revenue', type: 'revenue' });
  await createAccount(db, { accountId: wallet, name: 'pg wallet', type: 'liability' });
  return { clearing, revenue, wallet };
}

async function captured(a: { clearing: string; revenue: string }, amount: bigint) {
  const paymentId = randomUUID();
  await postTransaction(db, {
    idempotencyKey: randomUUID(),
    kind: 'capture',
    paymentId,
    entries: [
      { accountId: a.clearing, amount },
      { accountId: a.revenue, amount: -amount },
    ],
  });
  return paymentId;
}

describe.skipIf(!URL)('real Postgres concurrency (DATABASE_URL)', () => {
  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: URL, max: 12 });
    db = drizzle(pool, { schema }) as unknown as Db;
    await runMigrations(db);
  });
  afterAll(async () => {
    await pool?.end();
  });

  it('same key on two connections: B waits for A, then replays A’s response; one transaction exists', async () => {
    const a = await accounts();
    const key = randomUUID();
    const input = {
      idempotencyKey: key,
      kind: 'transfer' as const,
      entries: [
        { accountId: a.clearing, amount: 5n },
        { accountId: a.wallet, amount: -5n },
      ],
    };
    const hold = gate();
    const claimedByA = gate();
    const txA = db.transaction(async (tx) => {
      const requestHash = hashPayload({ entries: input.entries, kind: input.kind, paymentId: null });
      const claim = await claimOrReplay(tx, key, requestHash);
      expect(claim.claimed).toBe(true);
      const res = await postTransaction(db, input, tx);
      await completeKey(tx, key, res);
      claimedByA.open();
      await hold.opened;
      return res;
    });
    await claimedByA.opened;
    const txB = postTransaction(db, input);
    expect(await stillBlocked(txB)).toBe('blocked');
    hold.open();
    const [ra, rb] = await Promise.all([txA, txB]);
    expect(rb).toEqual(ra);
    expect(await balance(db, a.wallet)).toBe(-5n);
  });

  it('same key, A rolls back: B then claims the key and posts once', async () => {
    const a = await accounts();
    const key = randomUUID();
    const input = {
      idempotencyKey: key,
      kind: 'transfer' as const,
      entries: [
        { accountId: a.clearing, amount: 7n },
        { accountId: a.wallet, amount: -7n },
      ],
    };
    const hold = gate();
    const claimedByA = gate();
    const txA = db.transaction(async (tx) => {
      const requestHash = hashPayload({ entries: input.entries, kind: input.kind, paymentId: null });
      await claimOrReplay(tx, key, requestHash);
      await postTransaction(db, input, tx);
      claimedByA.open();
      await hold.opened;
      throw new Error('A crashes before commit');
    });
    await claimedByA.opened;
    const txB = postTransaction(db, input);
    expect(await stillBlocked(txB)).toBe('blocked');
    hold.open();
    await expect(txA).rejects.toThrow('A crashes before commit');
    await txB;
    expect(await balance(db, a.wallet)).toBe(-7n);
  });

  it('two refunds racing on one payment: B waits on the payment lock, then sees A’s refund and is capped', async () => {
    const a = await accounts();
    const paymentId = await captured(a, 100n);
    const hold = gate();
    const refundedByA = gate();
    const txA = db.transaction(async (tx) => {
      const key = randomUUID();
      await claimOrReplay(tx, key, hashPayload({ op: 'refund', paymentId, amount: 60n }));
      const res = await refund(db, { idempotencyKey: key, paymentId, amount: 60n }, tx);
      await completeKey(tx, key, res);
      refundedByA.open();
      await hold.opened;
    });
    await refundedByA.opened;
    const txB = refund(db, { idempotencyKey: randomUUID(), paymentId, amount: 60n });
    expect(await stillBlocked(txB)).toBe('blocked');
    hold.open();
    await txA;
    await expect(txB).rejects.toBeInstanceOf(RefundCapExceededError);
    await expect(txB).rejects.toMatchObject({ remaining: 40n });
    expect(await balance(db, a.clearing)).toBe(40n);
  });

  it('twelve unsynchronised refunds of 30 on a 100 capture: exactly three succeed', async () => {
    const a = await accounts();
    const paymentId = await captured(a, 100n);
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () => refund(db, { idempotencyKey: randomUUID(), paymentId, amount: 30n })),
    );
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    const capped = results.filter((r) => r.status === 'rejected' && r.reason instanceof RefundCapExceededError).length;
    expect({ ok, capped }).toEqual({ ok: 3, capped: 9 });
    expect(await balance(db, a.clearing)).toBe(10n);
  });

  it('one webhook event delivered on many connections at once is applied once', async () => {
    const a = await accounts();
    const nowS = Math.floor(Date.now() / 1000);
    const handler = await createWebhookHandler(db, {
      secret: SECRET,
      asset: 'USDC',
      clearingAccountId: a.clearing,
      revenueAccountId: a.revenue,
      clock: { now: () => nowS * 1000 },
    });
    const raw = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'payment.captured', paymentId: randomUUID(), asset: 'USDC', amount: '250' });
    const req = { rawBody: raw, headers: { 'ossuary-timestamp': String(nowS), 'ossuary-signature': signWebhook(SECRET, nowS, raw) } };
    const results = await Promise.all(Array.from({ length: 10 }, () => handler(req)));
    expect(results.every((r) => r.status === 200)).toBe(true);
    const outcomes = results.map((r) => r.body.outcome).sort();
    expect(outcomes).toEqual(['applied', ...Array(9).fill('duplicate')]);
    expect(await balance(db, a.clearing)).toBe(250n);
  });
});
