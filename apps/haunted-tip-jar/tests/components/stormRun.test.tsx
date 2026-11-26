// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runDuel, type Duel, type Phase } from '../../src/poltergeist';
import { createStormRun } from '../../src/stormRun';
import { PoltergeistPanel } from '../../src/ui/PoltergeistPanel';

/*
 * Review finding apps 5: leaving the Poltergeist page mid-storm orphaned the
 * storm and re-enabled the button when the page was opened again, so two
 * storms could run at once.
 */

afterEach(cleanup);

/** A real duel whose finish the test controls. */
function gatedRunner() {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const calls: number[] = [];
  const run = vi.fn(async (seed: number, size: number, onPhase: (p: Phase) => void): Promise<Duel> => {
    calls.push(seed);
    const duel = await runDuel(seed, size, onPhase);
    await gate;
    return duel;
  });
  return { run, release, calls };
}

describe('the storm outlives the panel', () => {
  it('leave mid-storm and come back: still running, button disabled; then the result shows; one storm in all', async () => {
    const { run, release } = gatedRunner();
    const store = createStormRun(run);
    const user = userEvent.setup();

    const first = render(<PoltergeistPanel store={store} initialSize={30} minSize={21} replayMs={0} />);
    await user.click(screen.getByTestId('summon-button'));
    await waitFor(() => expect(screen.getByTestId('summon-button')).toBeDisabled());
    first.unmount(); // the user opens the jar page

    render(<PoltergeistPanel store={store} initialSize={30} minSize={21} replayMs={0} />);
    expect(screen.getByTestId('summon-button')).toBeDisabled();
    expect(screen.getByTestId('storm')).toHaveAttribute('data-state', 'running');
    // Submitting again (keyboard, or a stale enabled button) does not start a second storm.
    await act(async () => {
      expect(await Promise.race([store.start(7, 30), new Promise((r) => setTimeout(() => r('pending'), 50))])).toBe(false);
    });

    await act(async () => release());
    await waitFor(() => expect(screen.getByTestId('storm-status')).toHaveTextContent(/^Storm finished: drift 0\.00 USDC on Ossuary/), { timeout: 60_000 });
    expect(screen.getByTestId('summon-button')).toBeEnabled();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('a result that finished while the page was closed is shown at once when it is opened', async () => {
    const store = createStormRun(runDuel);
    await store.start(7, 30);
    render(<PoltergeistPanel store={store} initialSize={30} minSize={21} />);
    expect(screen.getByTestId('drift-ossuary')).toHaveTextContent(/^0\.00$/);
    expect(screen.getByTestId('summon-button')).toBeEnabled();
    expect(screen.getByLabelText('Seed')).toHaveValue('7');
    expect(screen.getByLabelText(/Events/)).toHaveValue('30');
  });
});
