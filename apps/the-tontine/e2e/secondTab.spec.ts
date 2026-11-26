import { expect, test } from '@playwright/test';

/*
 * Review finding apps 9: a second tab cannot open the ledger (another tab holds
 * it), so it never uses the PGlite files, and preloading them there only earned
 * "preloaded but not used" console warnings. The second tab must not preload.
 */
test('a second tab shows the other-tab message and logs no unused-preload warning', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'The Midnight Circle', level: 2 })).toBeVisible({ timeout: 60_000 });
  // The first tab does preload.
  expect(await page.locator('link[rel="preload"][as="fetch"]').count()).toBe(3);

  const second = await context.newPage();
  const warnings: string[] = [];
  second.on('console', (m) => {
    if (/preload/i.test(m.text())) warnings.push(`${m.type()}: ${m.text()}`);
  });
  await second.goto('/');
  await expect(second.getByText(/open in another tab/i)).toBeVisible({ timeout: 60_000 });
  // Chromium reports an unused preload a few seconds after the load event.
  await second.waitForTimeout(6000);
  expect(await second.locator('link[rel="preload"][as="fetch"]').count()).toBe(0);
  expect(warnings).toEqual([]);
});
