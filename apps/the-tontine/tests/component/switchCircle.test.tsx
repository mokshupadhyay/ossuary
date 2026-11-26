// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { memoryRuntime, type Runtime, type Session } from '../../src/runtime/runtime';
import { App } from '../../src/ui/App';

/*
 * Review finding apps 8: switching circles while an action was in flight
 * jumped back to the old circle when the action finished, because the action
 * reloaded the circle that was selected when it started.
 */

/** A runtime with a second circle, whose contribute() waits for the test to release it. */
function slowContributeRuntime() {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const base = memoryRuntime();
  let dawn = '';
  const wrap = async (s: Session) => {
    dawn = await s.service.createCircle({ name: 'The Dawn Circle', members: ['Ada', 'Bo', 'Cy'], contribution: 1_000_000n });
    const contribute = s.service.contribute.bind(s.service);
    s.service.contribute = async (...args) => {
      await gate;
      return contribute(...args);
    };
    return s;
  };
  const runtime: Runtime = {
    open: async (onStage) => wrap(await base.open(onStage)),
    reset: async (current, onStage) => wrap(await base.reset(current, onStage)),
  };
  return { runtime, release, dawn: () => dawn };
}

describe('switching circles during an action', () => {
  it('stays on the circle the user picked when the action finishes', async () => {
    const slow = slowContributeRuntime();
    const user = userEvent.setup();
    render(<App runtime={slow.runtime} />);
    const select = (await screen.findByLabelText('Circle')) as HTMLSelectElement;
    const midnight = [...select.options].find((o) => o.text === 'The Midnight Circle')!.value;
    if (select.value !== midnight) await user.selectOptions(select, midnight);
    await screen.findByRole('heading', { name: 'The Midnight Circle', level: 2 });

    // Start a contribution on the Midnight Circle; it hangs until released.
    await user.click(screen.getByRole('button', { name: 'Record 50.00 USDC from Nkechi' }));

    // Switch to the Dawn Circle while it is in flight.
    await user.selectOptions(screen.getByLabelText('Circle'), slow.dawn());
    await screen.findByRole('heading', { name: 'The Dawn Circle', level: 2 });

    await act(async () => slow.release());
    // The contribution finishes and the view reloads; it must still be the Dawn Circle.
    await waitFor(() => expect(screen.getByTestId('announcer')).toHaveTextContent(/Nkechi.*is in the pot/));
    await new Promise((r) => setTimeout(r, 300));
    expect(document.getElementById('circle-title')).toHaveTextContent('The Dawn Circle');
    expect((screen.getByLabelText('Circle') as HTMLSelectElement).value).toBe(slow.dawn());
  });
});
