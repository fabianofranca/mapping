import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
test.use({ viewport: { width: 900, height: 720 } });
test('zz diag: Incomplete table in CI', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file][accept^=".zip"]:not([data-library-zip])').setInputFiles({
    name: 'full-example.zip', mimeType: 'application/zip', buffer: readFileSync('examples/full-example.zip'),
  });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.waitForTimeout(2000);
  for (const key of ['1', '2', '3', '5']) await page.keyboard.press(`Control+Shift+${key}`);
  const t = page.locator('.incomplete-table');
  await expect(t).toBeVisible();
  const text = (await t.innerText()).replace(/\n+/g, ' | ');
  expect('DIAG>> ' + text).toBe('');
});
