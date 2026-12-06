import { expect, test, type Page } from '@playwright/test';
import { buildGitFixture, installGitFixture, type GitFixture } from './gitFixture';

// Finding 1.3 of #4338 (fix phase CL1): closing a History view whose commit has images must not
// draw a closed bitmap (`drawImage` on a detached image source, a `pageerror` in Konva's scene).

let fixture: GitFixture;
test.beforeAll(() => {
  fixture = buildGitFixture();
});

const frames = (page: Page, count: number) =>
  page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r));
  }, count);

test('Back to the project after a commit with images raises no page error', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await installGitFixture(page, fixture);
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.locator('[data-strip-window="history"]').click();
  await page.getByRole('button', { name: 'Connect repository…' }).click();
  await expect(page.locator('[data-history-commits]')).toHaveAttribute(
    'data-history-commits',
    '3',
  );
  for (let round = 0; round < 6; round++) {
    await page
      .locator('[data-history-row]')
      .filter({ hasText: round % 2 ? 'First version' : 'Add banner' })
      .locator('[data-history-key]')
      .click();
    await expect(page.locator('[data-history-view]').first()).toHaveAttribute(
      'data-history-view',
      'snapshot',
    );
    if (round > 0) await frames(page, round === 1 ? 1 : 3);
    await page.getByRole('button', { name: 'Back to the project' }).click();
    await expect(page.locator('[data-history-view]')).toHaveCount(0);
    await frames(page, 10);
  }
  expect(errors).toEqual([]);
});
