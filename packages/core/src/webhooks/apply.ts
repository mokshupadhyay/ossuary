/*
 * Lock order. Every webhook transaction takes locks in this order:
 *   1. the `webhook_events` row for this event id (the inbox insert);
 *   2. the `payment_states` row for the payment (`FOR UPDATE`);
 *   3. the payment's parked `webhook_events` rows, `ORDER BY received_seq FOR UPDATE`
 *      (capture events only);
 *   4. the ledger key row in `idempotency_records` (the claim);
 *   5. the payment's `transactions` rows, `ORDER BY id FOR UPDATE` (inside `refund`);
 *   6. the account rows, `ORDER BY account_id FOR UPDATE` (inside `postTransaction`).
 *
 * Steps 4-6 are the ledger's own order. A plain `postTransaction` or `refund`
 * call takes only locks 4-6, in that same order, and never takes locks 1-3.
 * Lock 1 is unique per event id, and lock 2 is taken before any ledger lock, so
 * a waits-for cycle between a webhook transaction and a plain ledger call is
 * impossible. Two webhook transactions for one payment serialize on lock 2
 * before reaching 3-6. Lock 3 rows all belong to the payment whose lock 2 is
 * already held, and are taken in `received_seq` order.
 *
 * PGlite has one connection and runs transactions one at a time, so the PGlite
 * suite does not exercise this ordering. `tests/integration/postgresConcurrency.test.ts`
 * (runs only with DATABASE_URL) checks on a real server that racing deliveries
 * of one event apply once, that racing refunds on one payment serialise on the
 * payment's transaction rows, and that one idempotency key is claimed once. It
 * does not test deadlock freedom between webhook and plain ledger transactions;
 * that rests on the argument above.
 */
import { randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.js';
import { claimOrReplay, completeKey } from '../ledger/idempotency.js';
import { hashPayload } from '../ledger/hash.js';
import { postTransaction } from '../ledger/postTransaction.js';
import { refund, refundableRemaining } from '../ledger/refund.js';
import {
  NormalBalanceViolationError,
  PaymentNotFoundError,
  RefundAllocationError,
  RefundCapExceededError,
} from '../errors/index.js';
import type { OutboxPayload } from '../outbox/types.js';
import { outboxMessages, paymentStates, transactions, webhookEvents } from '../schema/index.js';
import { ledgerKeyFor, outboxKeyFor } from './keys.js';
import type { InboxOutcome, WebhookConfig } from './handler.js';
import type { ParsedEvent } from './parse.js';

type PaymentStatus = 'pending' | 'captured' | 'partially_refunded' | 'refunded';
const RANK: Record<PaymentStatus, number> = { pending: 0, captured: 1, partially_refunded: 2, refunded: 3 };

/** Inbox reason for a refund webhook whose payment was captured with postTransaction, not a webhook. */
export const LEDGER_CAPTURED_REASON =
  'payment was captured through the ledger API, not a webhook; refund it with refund()';

/** Moves a payment's state forward only. A lower-ranked status never overwrites a higher one. */
export function raisedStatus(current: PaymentStatus | null, next: PaymentStatus): PaymentStatus {
  return current !== null && RANK[current] >= RANK[next] ? current : next;
}

async function setInbox(
  tx: Tx,
  eventId: string,
  status: 'applied' | 'parked' | 'ignored' | 'rejected',
  rejectionReason?: string,
): Promise<void> {
  await tx
    .update(webhookEvents)
    .set({ status, rejectionReason: rejectionReason ?? null })
    .where(eq(webhookEvents.eventId, eventId));
}

/** Claims the event's derived ledger key. Returns a stored response if the change already exists. */
async function claimLedgerKey(sp: Tx, eventId: string) {
  const key = ledgerKeyFor(eventId);
  const claim = await claimOrReplay(sp, key, hashPayload({ op: 'webhook', eventId }));
  return { key, replay: claim.claimed ? null : claim.response };
}

async function enqueue(
  tx: Tx,
  cfg: WebhookConfig,
  topic: 'payment.captured' | 'payment.refunded',
  payload: OutboxPayload,
): Promise<void> {
  await tx.insert(outboxMessages).values({
    id: randomUUID(),
    idempotencyKey: outboxKeyFor(payload.eventId, topic),
    eventId: payload.eventId,
    paymentId: payload.paymentId,
    topic,
    payload,
    nextAttemptAt: new Date(cfg.clock.now()),
  });
}

/**
 * The inbox reason for a refund that cannot be applied for a money reason, or
 * `null` for any other error (which must roll the whole event back, so the
 * rail retries it). Every typed refund failure has a reason here.
 */
export function refundRejectionReason(e: unknown): string | null {
  if (e instanceof RefundCapExceededError) return `refund exceeds remaining ${e.remaining}`;
  if (e instanceof NormalBalanceViolationError) {
    return `refund would take account ${e.accountId} past its normal balance (${e.balance}); the funds were already moved out`;
  }
  if (e instanceof RefundAllocationError) {
    return `refund cannot be allocated: ${e.unallocated} of ${e.requested} not reversible on the ${e.side} side`;
  }
  if (e instanceof PaymentNotFoundError) return 'payment has no capture in the ledger';
  return null;
}

/**
 * Applies a refund event (fresh or previously parked) against a captured
 * payment. A refund that cannot be applied for a money reason (over the cap,
 * or the funds were already paid out, see `refundRejectionReason`) rolls back
 * only its savepoint and is recorded as `rejected` with the reason: no money
 * moves, no outbox message is written, and the handler answers 200 `rejected`,
 * so the rail does not retry it. Any other error propagates and rolls back the
 * whole event.
 */
async function applyRefund(
  tx: Tx,
  db: Db,
  cfg: WebhookConfig,
  eventId: string,
  paymentId: string,
  amount: bigint,
): Promise<'applied' | 'rejected'> {
  let transactionId: string;
  try {
    transactionId = await tx.transaction(async (sp) => {
      const { key, replay } = await claimLedgerKey(sp, eventId);
      if (replay) return replay.transactionId;
      const response = await refund(db, { idempotencyKey: key, paymentId, amount }, sp);
      await completeKey(sp, key, response);
      return response.transactionId;
    });
  } catch (e) {
    const reason = refundRejectionReason(e);
    if (reason === null) throw e;
    await setInbox(tx, eventId, 'rejected', reason);
    return 'rejected';
  }

  // Nothing left to refund: 'refunded' (the highest rank); otherwise 'partially_refunded'.
  // Both rank above 'captured', and remaining only shrinks, so this only moves forward.
  const left = await refundableRemaining(tx, paymentId);
  await tx
    .update(paymentStates)
    .set({ status: left === 0n ? 'refunded' : 'partially_refunded', updatedAt: sql`now()` })
    .where(eq(paymentStates.paymentId, paymentId));
  await tx
    .update(webhookEvents)
    .set({
      status: 'applied',
      rejectionReason: null,
      ledgerTransactionId: transactionId,
      appliedAt: new Date(cfg.clock.now()),
    })
    .where(eq(webhookEvents.eventId, eventId));
  await enqueue(tx, cfg, 'payment.refunded', {
    eventId,
    paymentId,
    ledgerTransactionId: transactionId,
    asset: cfg.asset,
    amount: amount.toString(),
  });
  return 'applied';
}

async function applyCapture(
  tx: Tx,
  db: Db,
  cfg: WebhookConfig,
  event: Extract<ParsedEvent, { known: true }>,
  state: { status: PaymentStatus | null; capturedEventId: string | null },
): Promise<InboxOutcome> {
  const { capturedEventId } = state;
  const amount = event.amount as bigint;
  if (capturedEventId !== null) {
    await setInbox(tx, event.id, 'rejected', 'duplicate capture');
    return 'rejected';
  }

  const transactionId = await tx.transaction(async (sp) => {
    const { key, replay } = await claimLedgerKey(sp, event.id);
    if (replay) return replay.transactionId;
    const response = await postTransaction(
      db,
      {
        idempotencyKey: key,
        kind: 'capture',
        paymentId: event.paymentId,
        entries: [
          { accountId: cfg.clearingAccountId, amount },
          { accountId: cfg.revenueAccountId, amount: -amount },
        ],
      },
      sp,
    );
    await completeKey(sp, key, response);
    return response.transactionId;
  });

  await tx
    .update(paymentStates)
    .set({
      capturedEventId: event.id,
      status: raisedStatus(state.status, 'captured'),
      updatedAt: sql`now()`,
    })
    .where(eq(paymentStates.paymentId, event.paymentId));
  await tx
    .update(webhookEvents)
    .set({ ledgerTransactionId: transactionId, appliedAt: new Date(cfg.clock.now()) })
    .where(eq(webhookEvents.eventId, event.id));
  await enqueue(tx, cfg, 'payment.captured', {
    eventId: event.id,
    paymentId: event.paymentId,
    ledgerTransactionId: transactionId,
    asset: event.asset,
    amount: amount.toString(),
  });

  // Apply refunds that arrived before this capture, in arrival order.
  const parked = await tx
    .select({ eventId: webhookEvents.eventId, amount: webhookEvents.amount })
    .from(webhookEvents)
    .where(and(eq(webhookEvents.paymentId, event.paymentId), eq(webhookEvents.status, 'parked')))
    .orderBy(asc(webhookEvents.receivedSeq))
    .for('update');
  for (const p of parked) {
    await applyRefund(tx, db, cfg, p.eventId, event.paymentId, p.amount as bigint);
  }
  return 'applied';
}

/**
 * Applies one verified, parsed rail event inside the caller's transaction.
 * Returns the outcome; the caller commits only if this returns.
 */
export async function applyEvent(
  tx: Tx,
  db: Db,
  cfg: WebhookConfig,
  event: ParsedEvent,
  rawBody: string,
): Promise<InboxOutcome> {
  // 1. Inbox claim. No row back means the event id already exists.
  const claimed = await tx
    .insert(webhookEvents)
    .values({
      eventId: event.id,
      type: event.type,
      paymentId: event.paymentId,
      amount: event.known ? event.amount : null,
      asset: event.asset,
      rawBody,
      status: 'applied',
    })
    .onConflictDoNothing({ target: webhookEvents.eventId })
    .returning({ eventId: webhookEvents.eventId });
  if (claimed.length === 0) return 'duplicate';

  // 2. Unknown types are recorded and otherwise ignored.
  if (!event.known) {
    await setInbox(tx, event.id, 'ignored');
    return 'ignored';
  }

  // 3. Payment lock: create the row if missing, then lock it.
  await tx.insert(paymentStates).values({ paymentId: event.paymentId }).onConflictDoNothing();
  const [state] = await tx
    .select({ status: paymentStates.status, capturedEventId: paymentStates.capturedEventId })
    .from(paymentStates)
    .where(eq(paymentStates.paymentId, event.paymentId))
    .for('update');
  if (!state) throw new Error('payment state row missing after insert');

  // 4. Branch on type.
  switch (event.type) {
    case 'payment.pending': {
      if (state.status === null) {
        await tx
          .update(paymentStates)
          .set({ status: 'pending', updatedAt: sql`now()` })
          .where(eq(paymentStates.paymentId, event.paymentId));
      }
      return 'applied';
    }
    case 'payment.captured':
      return applyCapture(tx, db, cfg, event, state);
    case 'payment.refunded': {
      if (state.capturedEventId === null) {
        // Captured through the ledger API, not a webhook: no capture webhook is coming,
        // so parking would wait forever. Reject with the reason instead.
        const [apiCapture] = await tx
          .select({ id: transactions.id })
          .from(transactions)
          .where(and(eq(transactions.paymentId, event.paymentId), eq(transactions.kind, 'capture')))
          .limit(1);
        if (apiCapture) {
          await setInbox(tx, event.id, 'rejected', LEDGER_CAPTURED_REASON);
          return 'rejected';
        }
        await setInbox(tx, event.id, 'parked');
        return 'parked';
      }
      return applyRefund(tx, db, cfg, event.id, event.paymentId, event.amount as bigint);
    }
    default: {
      const unreachable: never = event;
      throw new Error(`unhandled event type: ${String(unreachable)}`);
    }
  }
}
