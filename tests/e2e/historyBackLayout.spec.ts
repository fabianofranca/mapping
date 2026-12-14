import { expect, test } from '@playwright/test';
import { buildGitFixture, installGitFixture, type GitFixture } from './gitFixture';

// Finding 1.5 of #5229 (fix phase CL1): at 900 x 720, **Back to the project** from the History view
// keeps the tool columns inside the window (the right column is not left at its 1280 width).

let fixture: GitFixture;
test.beforeAll(() => {
  fixture = buildGitFixture();
});

const columns = (page: import('@playwright/test').Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.tool-column')].map((c) => {
      const r = c.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right) };
    }),
  );

test('Back to the project at 900 px keeps the tool columns inside the window', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await installGitFixture(page, fixture);
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  if ((await columns(page)).length < 2) {
    await page.locator('[data-strip-window="details"]').click();
  }
  expect(await columns(page)).toHaveLength(2);
  await page.locator('[data-strip-window="history"]').click();
  await page.getByRole('button', { name: 'Connect repository…' }).click();
  await expect(page.locator('[data-history-commits]')).toHaveAttribute(
    'data-history-commits',
    '3',
  );
  await page
    .locator('[data-history-row]')
    .filter({ hasText: 'Add banner' })
    .locator('[data-history-key]')
    .click();
  await expect(page.locator('[data-history-view]').first()).toHaveAttribute(
    'data-history-view',
    'snapshot',
  );
  await page.getByRole('button', { name: 'Back to the project' }).click();
  await expect(page.locator('[data-history-view]')).toHaveCount(0);
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const after = await columns(page);
  for (const c of after) expect(c.right).toBeLessThanOrEqual(900);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(900);
});
