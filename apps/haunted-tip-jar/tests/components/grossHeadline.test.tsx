// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PoltergeistReport } from '@ossuary/core/poltergeist';
import { DriftMeter, finishedText } from '../../src/ui/PoltergeistPanel';

/*
 * Review finding core 8: the headline drift netted lost money against
 * conjured money, so a double payout (pot short by x, a member over by x) read
 * 0.00. The headline must be the gross drift, lost + conjured.
 */

const accounts = (pot: bigint, m0: bigint) => [
  { account: 'pot', drift: pot.toString() },
  { account: 'member:m0', drift: m0.toString() },
  ...['m1', 'm2', 'm3', 'm4'].map((m) => ({ account: `member:${m}`, drift: '0' })),
];

function report(target: 'ossuary' | 'twin', pot: bigint, m0: bigint): PoltergeistReport {
  const lost = (pot > 0n ? pot : 0n) + (m0 > 0n ? m0 : 0n);
  const conjured = (pot < 0n ? -pot : 0n) + (m0 < 0n ? -m0 : 0n);
  const zero = { total: '0', accounts: accounts(0n, 0n) };
  return {
    schema: 'ossuary/poltergeist-report',
    version: 2,
    generator: 1,
    seed: 7,
    size: 30,
    ensureEveryFault: true,
    target,
    asset: 'USDC',
    decimals: 6,
    events: { planned: 0, attempts: 0, retries: 0, crashes: 0 },
    faults: [],
    honest: { units: 0, deliveries: 0, drift: zero },
    drift: {
      total: (pot + m0).toString(),
      accounts: accounts(pot, m0),
      gross: (lost + conjured).toString(),
      conjured: conjured.toString(),
      lost: lost.toString(),
      doubleCreditedMembers: m0 < 0n ? 1 : 0,
    },
    settleDrift: zero,
    fractionalBalances: [],
    blocked: [],
    drifted: [],
    counterexample: null,
  };
}

afterEach(cleanup);

describe('headline drift is gross (lost + conjured)', () => {
  // A double-tapped payout of 32.687968 USDC: the pot is short by what the member has too much.
  const twin = report('twin', 32_687_968n, -32_687_968n);
  const ossuary = report('ossuary', 0n, 0n);

  it('the meter shows 65.38, not the netted 0.00, and lists lost, conjured and net', () => {
    render(<DriftMeter title="Vibe Pay (twin)" report={twin} />);
    expect(screen.getByTestId('drift-twin')).toHaveTextContent(/^65\.38$/);
    expect(screen.getByTestId('drift-twin')).toHaveAttribute('title', 'Exactly 65.375936 USDC');
    const meter = screen.getByTestId('meter-twin');
    expect(within(meter).getByText('Lost').nextElementSibling).toHaveTextContent('32.687968');
    expect(within(meter).getByText('Conjured').nextElementSibling).toHaveTextContent('32.687968');
    expect(within(meter).getByText('Net').nextElementSibling).toHaveTextContent('0.000000');
  });

  it('the finished announcement uses the gross amount', () => {
    expect(finishedText({ seed: 7, size: 30, ossuary, twin })).toBe(
      'Storm finished: drift 0.00 USDC on Ossuary, 65.38 USDC on Vibe Pay (seed 7, 30 events).',
    );
  });
});
