import { describe, expect, it } from 'vitest';
import { checkSource, identifierParts, isMoneyIdentifier } from '../../src/checker.js';
import { checkMoneyCode } from '../../src/tools/checkMoneyCode.js';

/*
 * Regression tests for the independent review of the power
 * (docs/session-review-fixes.md, power findings 1, 2, 3, 4, 10 and 11).
 * Each failed on the checker before its fix.
 */

const rules = (src: string, filename = 'x.ts') => [...new Set(checkSource(src, { filename }).map((v) => v.rule))].sort();

describe('power 1: no quadratic identifier split', () => {
  it('a 262,144-character run of capitals is checked in under 1 s, as a snippet and as a tool call', async () => {
    const src = 'A'.repeat(262_144);
    let t = performance.now();
    checkSource(src);
    expect(performance.now() - t).toBeLessThan(1000);
    t = performance.now();
    const r = await checkMoneyCode({ code: src }, { workspaceRoot: '/tmp' });
    expect(performance.now() - t).toBeLessThan(1000);
    expect(r).toMatchObject({ ok: true, data: { clean: true } });
  });

  it.each([
    ['capitals then a money word', `amount${'A'.repeat(262_138)}`],
    ['capitals with one lowercase letter at the end of each run', `${'A'.repeat(500)}b`.repeat(523)],
    ['alternating case', 'aB'.repeat(131_072)],
  ])('%s: under 1 s', (_name, src) => {
    const t = performance.now();
    checkSource(src);
    expect(performance.now() - t).toBeLessThan(1000);
  });

  it('splits the same way as before, and ignores identifiers over the cap', () => {
    expect(identifierParts('paidOutUSDCTotal_minor')).toEqual(['paid', 'out', 'usdc', 'total', 'minor']);
    expect(identifierParts('HTTPServer2Go')).toEqual(['http', 'server2', 'go']);
    expect(identifierParts('x'.repeat(129))).toEqual([]);
    expect(isMoneyIdentifier(`amount${'X'.repeat(200)}`)).toBe(false);
  });
});

describe('power 2: bugs the README table says it flags', () => {
  it.each([
    ['every SET column, not only the first', 'UPDATE wallets SET updated_at = now(), balance = balance - 5 WHERE id = 1;', 'w.sql', 'mutable-balance'],
    ['a SET list inside a template', 'await sql`UPDATE wallets SET note = ${n}, balance = balance + ${amount} WHERE id = ${id}`;', 'w.ts', 'mutable-balance'],
    ['this.balance = this.balance - amount', 'this.balance = this.balance - amount;', 'w.ts', 'mutable-balance'],
    ['wallet.balance = wallet.balance + amount', 'wallet.balance = wallet.balance + amount;', 'w.ts', 'mutable-balance'],
    ['Prisma increment', 'await prisma.wallet.update({ where: { id }, data: { balance: { increment: amount } } });', 'w.ts', 'mutable-balance'],
    ['knex increment', "await knex('wallets').where({ id }).increment('balance', amount);", 'w.ts', 'mutable-balance'],
    ["headers['x-signature'] == expected", "if (headers['x-signature'] == expected) ok();", 'wh.ts', 'unverified-webhook'],
    ['!== computed', "if (req.headers['x-signature'] !== computed) throw 1;", 'wh.ts', 'unverified-webhook'],
    ['computeHmac(body) === header', 'const valid = computeHmac(body) === header;', 'wh.ts', 'unverified-webhook'],
    ["mac.toString('hex') === provided", "return mac.toString('hex') === provided;", 'wh.ts', 'unverified-webhook'],
    ['untyped total += t.amount / 100', 'let total = 0;\nfor (const t of tips) total += t.amount / 100;', 't.ts', 'float-money'],
    ['return dollars * 100', 'function toCents(dollars) { return dollars * 100; }', 'c.ts', 'float-money'],
  ])('%s', (_name, src, filename, rule) => {
    expect(rules(src, filename)).toContain(rule);
  });

  it('bigint arithmetic and constant-time compares stay clean', () => {
    expect(rules('const cents = amount * 100n;\nconst half = total / 2n;\n')).toEqual([]);
    expect(rules('UPDATE payments SET status = $1, updated_at = now() WHERE id = $2;', 'p.sql')).toEqual([]);
    expect(rules("if (!timingSafeEqual(Buffer.from(mac.toString('hex')), Buffer.from(provided))) throw 1;")).toEqual([]);
    expect(rules('next.total = prev.total + 1n;')).toEqual([]);
  });
});

describe('power 3: evidence is code in the same top-level statement', () => {
  it('a mention in a string or a comment does not count as an idempotency key', () => {
    expect(rules("const msg = 'idempotency is hard';\nawait postTransaction(db, { kind: 'transfer', entries });")).toContain('missing-idempotency-key');
    expect(rules("// TODO add idempotency\nawait postTransaction(db, { kind: 'transfer', entries });")).toContain('missing-idempotency-key');
  });

  it('a key in one function does not cover a money call in another', () => {
    const src = [
      'export async function a(idempotencyKey: string) {',
      "  return postTransaction(db, { idempotencyKey, kind: 'transfer', entries });",
      '}',
      'export async function b() {',
      "  return postTransaction(db, { kind: 'transfer', entries });",
      '}',
    ].join('\n');
    expect(checkSource(src).filter((v) => v.rule === 'missing-idempotency-key').map((v) => v.line)).toEqual([5]);
  });

  it('a cap check elsewhere does not cover a refund write', () => {
    expect(rules("const ok = remaining > 0;\nawait postTransaction(db, { idempotencyKey, kind: 'refund', entries });")).toContain('refund-over-capture');
  });

  it('naming a variable tx is not a transaction', () => {
    expect(rules('const tx = 1;\nawait db.insert(a).values({});\nawait db.insert(b).values({});')).toContain('write-outside-transaction');
  });

  it('importing a verifier without calling it does not verify', () => {
    expect(rules("import { verifyWebhook } from './v';\nexport async function webhook(req: Request) { const e = await req.json(); await markPaid(e.id); }", 'wh.ts')).toContain(
      'unverified-webhook',
    );
  });

  it('a verifier created in setup code still covers the handler', () => {
    const src = 'const handle = await createWebhookHandler(db, cfg);\n\nexport async function handleWebhook(req: Request) {\n  return handle({ rawBody: await req.text(), headers: req.headers });\n}\n';
    expect(rules(src, 'webhook.ts')).toEqual([]);
  });
});

describe('power 4: webhook handlers without the word "webhook"', () => {
  it.each([
    ['an Express rail callback', "app.post('/hooks/stripe', async (req, res) => { const e = req.body; await markPaid(e.id); res.sendStatus(200); });"],
    ['a router callback that sets a payment status', "router.post('/rail', async (req, res) => {\n  const e = req.body;\n  await db.update(payments).set({ status: 'captured' }).where(eq(payments.id, e.id));\n});"],
    ['a Next.js POST route that changes payment state', 'export async function POST(request: Request) {\n  const e = await request.json();\n  await markPaymentCaptured(e.paymentId);\n}'],
  ])('%s is checked for a signature', (_name, src) => {
    expect(rules(src, 'routes.ts')).toContain('unverified-webhook');
  });

  it('an ordinary POST route that changes no payment state is not a webhook', () => {
    expect(rules("app.post('/profile', async (req, res) => { const p = req.body; await saveProfile(p); res.sendStatus(204); });", 'routes.ts')).toEqual([]);
  });

  it('a verified rail callback is clean', () => {
    expect(
      rules("app.post('/hooks/rail', async (req, res) => {\n  const r = await handle({ rawBody: req.body, headers: req.headers });\n  verifyWebhook({ secret, rawBody: req.body, headers: req.headers, clock });\n});", 'routes.ts'),
    ).toEqual([]);
  });
});

describe('power 10: false positives', () => {
  it.each([
    ['dataTransfer in a drag-and-drop handler', "e.dataTransfer.setData('text', id); transfer(file);"],
    ["a 'refund page viewed' log line", "export const refundPolicyUrl = 'https://x/refund';\nawait db.insert(logs).values({ msg: 'refund page viewed' });"],
    ['totalPages: number', 'const totalPages: number = Math.ceil(rows / 20);'],
    ['feeBps: number', 'const feeBps: number = 290;'],
    ['totalWidth with Math.round', 'const totalWidth = Math.round(el.width);'],
    ['paidThisRound: number (a count of members)', 'interface View {\n  paidThisRound: number;\n}'],
  ])('%s is clean', (_name, src) => {
    expect(rules(src)).toEqual([]);
  });

  it('money next to those words is still flagged', () => {
    expect(rules('const potPerRound: number = 0;')).toEqual(['float-money']);
    expect(rules('const amountPaid: number = 0;')).toEqual(['float-money']);
    expect(rules('await transfer(fromId, toId, amount);')).toEqual(['missing-idempotency-key']);
  });
});

describe('power 11: snippets get the same file-type check as paths', () => {
  it('a snippet named pay.py is rejected as unsupported, like a path', async () => {
    const r = await checkMoneyCode({ code: 'def pay(amount: float):\n    return amount * 1.1\n', filename: 'pay.py' }, { workspaceRoot: '/tmp' });
    expect(r).toMatchObject({ ok: false, error: { code: 'unsupported_file_type' } });
  });

  it('supported names and snippets without a name are still checked', async () => {
    expect(await checkMoneyCode({ code: 'let amount: number = 0;', filename: 'tip.ts' }, { workspaceRoot: '/tmp' })).toMatchObject({ ok: true });
    expect(await checkMoneyCode({ code: 'SELECT 1;', filename: 'Q.SQL' }, { workspaceRoot: '/tmp' })).toMatchObject({ ok: true });
    expect(await checkMoneyCode({ code: 'let amount: number = 0;' }, { workspaceRoot: '/tmp' })).toMatchObject({ ok: true });
  });
});
