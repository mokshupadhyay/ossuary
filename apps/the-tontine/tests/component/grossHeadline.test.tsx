// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { finishedText } from '../../src/tontine/stormView';
import { PoltergeistPanel } from '../../src/ui/PoltergeistPanel';
import { report, result } from './reportFixture';

/*
 * Review finding core 8: the headline drift netted lost money against
 * conjured money. The fixture's Vibe Pay side is a double-tapped payout that
 * nets to 0.00 but moved 32.687968 USDC the wrong way twice: its headline
 * must be the gross 65.38 USDC.
 */
describe('headline drift is gross (lost + conjured)', () => {
  it('the meter and the summary show the gross amount, with the net beside it', async () => {
    render(<PoltergeistPanel running={false} phase={null} result={result} error={null} disabled={false} onSummon={() => undefined} />);
    const summary = await screen.findByTestId('seance-summary', {}, { timeout: 60_000 });
    expect(summary).toHaveTextContent(
      'Seed 7, 200 events. Ossuary drift 0.00 USDC. Vibe Pay drift 65.38 USDC (lost 32.69 USDC + conjured 32.69 USDC; net 0.00 USDC).',
    );
    const twin = within(screen.getByRole('article', { name: 'Vibe Pay' }));
    expect(twin.getByTestId('drift-vibe-pay')).toHaveTextContent('65.38 USDC');
    expect(twin.getByTestId('drift-vibe-pay')).toHaveAttribute('title', 'Exactly 65.375936 USDC');
    expect(twin.getByText('Drifting: money lost and conjured')).toBeInTheDocument();
    const ossuary = within(screen.getByRole('article', { name: 'Ossuary' }));
    expect(ossuary.getByTestId('drift-ossuary')).toHaveTextContent('0.00 USDC');
  });

  it('the finished announcement leads with the gross amount', () => {
    expect(finishedText(report('ossuary'), report('twin'))).toBe(
      'Storm finished: drift 0.00 USDC on Ossuary, 65.38 USDC (lost 32.69 USDC + conjured 32.69 USDC; net 0.00 USDC) on Vibe Pay.',
    );
  });
});
