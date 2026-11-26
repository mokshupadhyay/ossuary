import { expect, test } from '@playwright/test';

/*
 * Review finding apps 9: a second tab cannot open the jar (another tab holds
 * its database), so it never uses the PGlite files, and preloading them there
 * only earned "preloaded but not used" console warnings. Neither the second
 * tab nor a tab opened on a page without a database (the overlay, the
 * poltergeist until a storm runs) may preload.
 */
const preloads = (p: import('@playwright/test').Page) => p.locator('link[rel="preload"][as="fetch"]').count();

test('a second tab, and the overlay and poltergeist pages, log no unused-preload warning', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Spooky Streams' })).toBeVisible({ timeout: 60_000 });
  expect(await preloads(page)).toBe(3);

  for (const path of ['/', '/#/overlay', '/#/poltergeist']) {
    const tab = await context.newPage();
    const warnings: string[] = [];
    tab.on('console', (m) => {
      if (/preload/i.test(m.text())) warnings.push(`${m.type()}: ${m.text()}`);
    });
    await tab.goto(path);
    // Chromium reports an unused preload a few seconds after the load event.
    await tab.waitForTimeout(6000);
    expect(await preloads(tab), path).toBe(0);
    expect(warnings, path).toEqual([]);
    await tab.close();
  }
});
