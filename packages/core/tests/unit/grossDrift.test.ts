import { describe, expect, it } from 'vitest';
import { formatUnits, main, type CliIo } from '../../src/poltergeist/cli.js';
import { addEffect, emptyTruth, measureDrift } from '../../src/poltergeist/drift.js';
import { REPORT_VERSION } from '../../src/poltergeist/report.js';

/*
 * Review finding core 8: the signed total nets lost money against conjured
 * money, so a double payout (pot short by x, member over by x) showed 0. The
 * headline must be the gross damage, lost + conjured.
 */

describe('gross drift headline', () => {
  it('a double-paid payout nets to 0 but has gross drift lost + conjured', () => {
    const truth = addEffect(emptyTruth('USDC'), { captured: 100n, refunded: 0n, paidOut: { m0: 30n } });
    const d = measureDrift(truth, { asset: 'USDC', pot: 40n, members: new Map([['m0', 60n]]) });
    expect(d.total).toBe(0n);
    expect({ lost: d.lost, conjured: d.conjured }).toEqual({ lost: 30n, conjured: 30n });
    expect(d.gross).toBe(60n);
  });

  it('the report carries gross next to the net total, and the version is bumped for the new field', async () => {
    expect(REPORT_VERSION).toBe(2);
    let out = '';
    const io: CliIo = { stdout: (t) => void (out += t), stderr: () => {}, now: () => 0 };
    expect(await main(['--seed', '3', '--events', '30', '--target', 'twin', '--json'], io)).toBe(0);
    const r = JSON.parse(out);
    expect(BigInt(r.drift.gross)).toBe(BigInt(r.drift.lost) + BigInt(r.drift.conjured));
    expect(BigInt(r.drift.gross)).toBeGreaterThan(0n);
  });

  it('the CLI headline is the gross amount, with lost, conjured and net beside it', async () => {
    let json = '';
    let text = '';
    const io = (sink: (t: string) => void): CliIo => ({ stdout: sink, stderr: () => {}, now: () => 0 });
    await main(['--seed', '3', '--events', '30', '--target', 'twin', '--json'], io((t) => void (json += t)));
    await main(['--seed', '3', '--events', '30', '--target', 'twin'], io((t) => void (text += t)));
    const r = JSON.parse(json);
    const f = (s: string) => formatUnits(s, 6);
    expect(text.split('\n')[1]).toBe(
      `Drift: ${f(r.drift.gross)} USDC (lost ${f(r.drift.lost)} + conjured ${f(r.drift.conjured)}; net ${f(r.drift.total)})   double-credited members ${r.drift.doubleCreditedMembers}`,
    );
  });
});
