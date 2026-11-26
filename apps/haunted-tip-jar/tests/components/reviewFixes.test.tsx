// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Boot } from '../../src/boot';
import { openDatabase, type AppDb, type Db } from '../../src/db';
import { createJar, resetJar, type TipJar } from '../../src/jar';
import { createOverlayBus, type OverlayBus } from '../../src/overlayBus';
import { Announcer } from '../../src/ui/Announcer';
import { App } from '../../src/ui/App';
import { JarView } from '../../src/ui/JarView';
import { newClock } from '../helpers';

/*
 * Regression tests for the independent review of the apps
 * (docs/session-review-fixes.md, apps findings 2, 3 and 4).
 */

const WAIT = { timeout: 60_000 };

let app: AppDb;
let db: Db;
let bus: OverlayBus;
beforeAll(async () => {
  app = await openDatabase();
  db = app.db;
});
afterEach(() => {
  cleanup();
  bus?.close();
  vi.restoreAllMocks();
  window.location.hash = '';
});
afterAll(async () => {
  await app.close();
});

/** Renders the whole App on the jar page, with a boot that resets to a fresh jar on this database. */
async function mountApp() {
  bus = createOverlayBus({ channel: false });
  const opts = { clock: newClock(), bus, seed: false };
  const first = await createJar(db, opts);
  const boot = async (): Promise<Boot> => ({ kind: 'ready', app, jar: first, reset: () => resetJar(db, opts) });
  window.location.hash = '#/';
  render(<App boot={boot} bus={bus} intervalMs={0} />);
  await screen.findByTestId('goal-text', {}, WAIT);
  return first;
}

describe('apps 2: after "Reset jar" the haunted switch shows the new rail', () => {
  it('switch on, reset: the switch reads off, like the new rail', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    const first = await mountApp();
    await user.click(screen.getByRole('switch'));
    expect(screen.getByRole('switch')).toBeChecked();
    expect(first.rail.haunted).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Reset jar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reset jar' })).toBeEnabled(), WAIT);
    await screen.findByTestId('goal-text', {}, WAIT);
    expect(screen.getByRole('switch')).not.toBeChecked();
    expect(screen.getByText('Haunted rail (off)')).toBeInTheDocument();

    // And the switch still drives the rail it shows.
    await user.click(screen.getByRole('switch'));
    expect(screen.getByRole('switch')).toBeChecked();
  });
});

async function mountJar(before: (jar: TipJar) => Promise<void>, onReset?: () => Promise<void>) {
  bus = createOverlayBus({ channel: false });
  const jar = await createJar(db, { clock: newClock(), seed: false, bus });
  await before(jar);
  render(
    <Announcer>
      <JarView jar={jar} bus={bus} intervalMs={0} onReset={onReset} />
    </Announcer>,
  );
  await screen.findByTestId('goal-text', {}, WAIT);
  return jar;
}

describe('apps 3: a chargeback after a refund charges back what is left', () => {
  it('refund 4 of 10, then Chargeback: 6 USDC is charged back and the tip is reversed', async () => {
    const jar = await mountJar(async (j) => {
      const t = await j.sendTip(globalThis.crypto.randomUUID(), { viewer: 'Myrtle', amount: 10_000_000n, message: '' });
      if (!t.ok) throw new Error('tip failed');
    });
    const user = userEvent.setup();
    const row = await screen.findByTestId('tip-row', {}, WAIT);
    await user.type(within(row).getByLabelText(/Refund amount for Myrtle/), '4');
    await user.click(within(row).getByRole('button', { name: 'Refund Myrtle' }));
    await waitFor(() => expect(within(row).getByText('Partly reversed')).toBeInTheDocument(), WAIT);

    await user.click(within(row).getByRole('button', { name: "Chargeback Myrtle's tip" }));
    await waitFor(() => expect(within(row).getByTestId('tip-note')).toHaveTextContent('Charged back 6 USDC'), WAIT);
    await waitFor(() => expect(within(row).getByText('Reversed')).toBeInTheDocument(), WAIT);
    expect(await jar.coffin()).toMatchObject({ held: 0n, refunds: 4_000_000n, chargebacks: 6_000_000n, balanced: true });
  });

  it('a refund over what is left is rejected with the real reason and the amount left', async () => {
    await mountJar(async (j) => {
      const t = await j.sendTip(globalThis.crypto.randomUUID(), { viewer: 'Nick', amount: 10_000_000n, message: '' });
      if (!t.ok) throw new Error('tip failed');
    });
    const user = userEvent.setup();
    const row = await screen.findByTestId('tip-row', {}, WAIT);
    await user.type(within(row).getByLabelText(/Refund amount for Nick/), '4');
    await user.click(within(row).getByRole('button', { name: 'Refund Nick' }));
    await waitFor(() => expect(within(row).getByText('Partly reversed')).toBeInTheDocument(), WAIT);
    await user.type(within(row).getByLabelText(/Refund amount for Nick/), '7');
    await user.click(within(row).getByRole('button', { name: 'Refund Nick' }));
    await waitFor(
      () => expect(within(row).getByTestId('tip-note')).toHaveTextContent('Rejected: 7 USDC is more than the 6 USDC left on this tip'),
      WAIT,
    );
    expect(screen.getByTestId('announcer')).toHaveTextContent("Rejected: 7 USDC is more than the 6 USDC left on this tip. Nick's tip is unchanged.");
  });
});

describe('apps 4: no tip can be in flight during "Reset jar"', () => {
  it('while a tip is sending, Reset is disabled; while resetting, every money action is disabled', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let resetting!: () => void;
    const resetGate = new Promise<void>((r) => (resetting = r));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onReset = vi.fn(async () => {
      await resetGate;
    });
    const jar = await mountJar(async () => {}, onReset);
    const send = jar.sendTip.bind(jar);
    (jar as { sendTip: TipJar['sendTip'] }).sendTip = async (key, req) => {
      await gate;
      return send(key, req);
    };
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Your name'), 'Casper');
    await user.type(screen.getByLabelText('Amount (USDC)'), '1');
    await user.click(screen.getByRole('button', { name: /send tip/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /reset jar/i })).toBeDisabled(), WAIT);
    expect(onReset).not.toHaveBeenCalled();
    await act(async () => release());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reset jar' })).toBeEnabled(), WAIT);

    await user.click(screen.getByRole('button', { name: 'Reset jar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Resetting…' })).toBeDisabled(), WAIT);
    expect(screen.getByRole('button', { name: /send tip/i })).toBeDisabled();
    expect(screen.getByRole('switch')).toBeDisabled();
    expect(screen.getByRole('button', { name: /replay a stale webhook/i })).toBeDisabled();
    const row = await screen.findByTestId('tip-row', {}, WAIT);
    for (const b of within(row).getAllByRole('button')) expect(b).toBeDisabled();
    await act(async () => resetting());
  });
});
