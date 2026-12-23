import { expect, test } from '@playwright/test';
import { objectsReviewZip } from './objectFieldsFixture';

// R145.32 (#5789): at 1280×720 with Details open, a review row with a badge and the conflict flag (the long pt-BR
// ones) keeps part of its label on screen, so the row still says what it is and can be clicked by it.

test.use({ viewport: { width: 1280, height: 720 } });

test('no review row loses its label', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('mapping.locale', 'pt-BR');
    localStorage.setItem(
      'mapping.toolWindows',
      JSON.stringify({ open: ['tree', 'details'] }),
    );
  });
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'objects.zip',
      mimeType: 'application/zip',
      buffer: await objectsReviewZip({ conflict: true }),
    });
  await expect(page.locator('.canvas-host')).toBeVisible();
  await page.keyboard.press('Control+Shift+7');
  await page
    .locator('button')
    .filter({ hasText: /^(Revisar|Continuar)/ })
    .first()
    .click();
  await expect(page.locator('.review-row .flag-warn').first()).toBeVisible();
  const narrow = await page
    .locator('.review-row-label')
    .evaluateAll((labels) =>
      labels
        .map((l) => ({ text: l.textContent, width: l.getBoundingClientRect().width }))
        .filter((l) => l.width < Math.min(32, 8 * (l.text?.length ?? 0))),
    );
  expect(narrow).toEqual([]);
});
