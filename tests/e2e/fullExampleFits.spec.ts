import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { enterEdit } from './helpers';

// R11.4: the example's own components fit in the app, whose text metrics differ from the server's.

test('the full example opens with nothing in Incomplete', async ({ page }) => {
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
  // On failure, the message carries the screen's text: the list of what did not fit.
  await expect(page.getByText('No incomplete annotations.'))
    .toBeVisible()
    .catch(async (error: unknown) => {
      throw new Error(`${String(error)}\n${await page.locator('body').innerText()}`);
    });
});
