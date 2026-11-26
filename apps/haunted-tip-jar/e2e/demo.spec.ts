import { expect, test } from '@playwright/test';

/*
 * The full demo path against the built app: seeded jar → send a tip → refund it
 * → its ghost fades → count the coffin → summon the poltergeist.
 */
test('demo path', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // An overlay tab next to the jar, as OBS would have it.
  const overlay = await context.newPage();
  await overlay.goto('/#/overlay');
  await expect(overlay.getByRole('main', { name: 'Tip overlay' })).toBeVisible();

  // 1. Seeded jar.
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Spooky Streams' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('tip-row')).toHaveCount(5);
  await expect(page.getByTestId('goal-text')).toHaveText('31.25 of 100 USDC');

  // 2. Send a tip, double-clicking Send.
  await page.getByLabel('Your name').fill('Playwright Phantom');
  await page.getByLabel('Amount (USDC)').fill('6.66');
  await page.getByLabel('Message').fill('end to end, beyond the grave');
  await page.getByRole('button', { name: /send tip/i }).dblclick();
  const row = page.getByTestId('tip-row').filter({ hasText: 'Playwright Phantom' });
  await expect(row).toHaveCount(1);
  await expect(row.getByText('Arrived')).toBeVisible();
  await expect(page.getByTestId('goal-text')).toHaveText('37.91 of 100 USDC');

  // The ghost floats in, once, on the overlay tab and in the preview.
  const ghost = overlay.getByTestId('ghost').filter({ hasText: 'Playwright Phantom' });
  await expect(ghost).toHaveCount(1);
  await expect(ghost).toHaveAttribute('data-faded', 'false');
  await expect(page.getByTestId('ghost').filter({ hasText: 'Playwright Phantom' })).toHaveCount(1);

  // 3. Refund it in full (empty amount = what is left); a chargeback after that is rejected: nothing is left.
  await row.getByRole('button', { name: 'Refund Playwright Phantom' }).click();
  await expect(row.getByText('Reversed')).toBeVisible();
  await row.getByRole('button', { name: "Chargeback Playwright Phantom's tip" }).click();
  await expect(row.getByTestId('tip-note')).toHaveText(/^⛔ Rejected: 6\.66 USDC is more than the 0 USDC left on this tip$/);
  await expect(page.getByTestId('goal-text')).toHaveText('31.25 of 100 USDC');

  // 4. The ghost fades on the overlay.
  await expect(ghost).toHaveAttribute('data-faded', 'true');
  await expect(ghost).toContainText('refunded');

  // 5. Count the coffin.
  await page.getByRole('link', { name: 'Count the coffin' }).click();
  await expect(page.getByTestId('coffin-verdict')).toHaveText(/The coffin balances/);
  await expect(page.getByTestId('coffin-residual')).toHaveText('0.000000');
  await expect(page.getByRole('row', { name: /In: 6 tips captured/ })).toContainText('48.410000');
  await expect(page.getByRole('row', { name: /Out: refunds/ })).toContainText('14.160000');
  await expect(page.getByRole('row', { name: /Held in the jar/ })).toContainText('31.250000');

  // 6. Summon the poltergeist.
  await page.getByRole('link', { name: 'Summon the Poltergeist' }).click();
  await page.getByRole('button', { name: /summon the poltergeist/i }).click();
  // The storm animates: ghosts cross both lanes, then a replay where the twin climbs and Ossuary stays at 0.
  await expect(page.getByTestId('storm')).toBeVisible();
  await expect(page.getByTestId('sky-twin').locator('.sprite').first()).toBeVisible();
  await expect(page.locator('[data-testid="storm"][data-state="replaying"]')).toBeVisible({ timeout: 90_000 });
  await expect.poll(async () => Number(await page.getByTestId('storm-twin-drifted').textContent())).toBeGreaterThan(0);
  await expect(page.getByTestId('storm-ossuary-drifted')).toHaveText('0');
  await expect(page.getByTestId('drift-ossuary')).toHaveText('0.00', { timeout: 90_000 });
  await expect(page.getByTestId('drift-ossuary')).toHaveAttribute('title', 'Exactly 0.000000 USDC');
  await expect(page.getByTestId('drift-twin')).toHaveText('11,434.22');
  await expect(page.getByTestId('drift-twin')).toHaveAttribute('title', 'Exactly 11434.217255 USDC');
  // One sentence, in the one live region for the result.
  await expect(page.getByTestId('storm-status')).toHaveText('Storm finished: drift 0.00 USDC on Ossuary, 11,434.22 USDC on Vibe Pay (seed 7, 200 events).');
  await expect(page.locator('[aria-live]').filter({ hasText: 'Storm finished' })).toHaveCount(1);
  // The lanes rest with a faint graveyard and the meters' counts.
  await expect(page.getByTestId('rest-ossuary')).toContainText('73 buried · 0 got through');
  await expect(page.getByTestId('rest-twin')).toContainText('23 buried · 50 got through');
  // Ghosts by fault: the double-tap row drifted 8/8 but nets to zero; it shows lost and conjured instead.
  const doubleTap = page.getByRole('row', { name: /Concurrent double-tap/ });
  await expect(doubleTap).toContainText('8/8');
  await expect(doubleTap.getByRole('cell').nth(3)).toHaveText('2487.332129');
  await expect(doubleTap.getByRole('cell').nth(4)).toHaveText('2487.332129');
  await expect(page.getByTestId('cx-twin')).toContainText('fault');
  await expect(page.getByTestId('epitaphs').getByRole('listitem').first()).toContainText('buried by');

  // The jar is untouched by the storm.
  await page.getByRole('link', { name: 'Count the coffin' }).click();
  await expect(page.getByTestId('coffin-residual')).toHaveText('0.000000');
  await expect(page.getByRole('row', { name: /Held in the jar/ })).toContainText('31.250000');

  expect(errors).toEqual([]);
});
