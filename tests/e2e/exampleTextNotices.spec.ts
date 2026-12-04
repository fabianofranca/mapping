import { enterEdit } from './helpers';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// MD3 (#3248, decision 15, absorbing #3310): the example project was laid out by the MCP's text measurer (HarfBuzz,
// fractional widths), and CI's Linux Chromium measures the same texts with integer widths. The text tolerance of
// `size-differs` and `component-overflow` (5% on a size that follows the text) keeps the notices off, so Incomplete
// lists no "Size differs from its materialization" and the three chips and the button no "does not fit".
// Locally the Chromium measures fractional widths and it passes before the change; the CI of the PR is its check.

test.use({ viewport: { width: 1280, height: 800 } });

const SIZE_DIFFERS = 'Size differs from its materialization';
const DOES_NOT_FIT = 'The component does not fit';

test('the example lists no size difference and no overflow for its chips and button', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'full-example.zip',
      mimeType: 'application/zip',
      buffer: readFileSync('examples/full-example.zip'),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);
  await page.keyboard.press('Control+Shift+5');
  // The panel is open (a table, or its empty message), so the checks below are not vacuous.
  await expect(page.locator('.incomplete-table, .list-message').first()).toBeVisible();

  const reasons = page.locator('.incomplete-reasons li');
  await expect(reasons.filter({ hasText: SIZE_DIFFERS })).toHaveCount(0);
  for (const name of ['Chip Bluetooth', 'Chip Mobile data', 'Button Order again']) {
    const row = page.locator('tr.list-row').filter({ hasText: name });
    await expect(row.filter({ hasText: DOES_NOT_FIT })).toHaveCount(0);
  }
});
