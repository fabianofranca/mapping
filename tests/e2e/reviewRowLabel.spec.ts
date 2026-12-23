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

  // R145.32 (#5874 CL2 retest): the 32px floor is not reading. The page and the flag's text give way, and the summary
  // column narrows, before a label is cut under 100px (or under its whole text, when that is shorter).
  const unreadable = await page
    .locator('.review-row-label')
    .evaluateAll((labels) =>
      labels
        .map((l) => ({ text: l.textContent, width: l.clientWidth, whole: l.scrollWidth }))
        .filter((l) => l.width < Math.min(100, l.whole)),
    );
  expect(unreadable).toEqual([]);
  // The flag that gives way keeps its icon inside the chip.
  const cutIcons = await page.locator('.review-row-name .flag').evaluateAll(
    (flags) =>
      flags.filter((f) => {
        const chip = f.getBoundingClientRect();
        const icon = f.querySelector('.icon')!.getBoundingClientRect();
        return icon.left < chip.left || icon.right > chip.right || icon.width < 12;
      }).length,
  );
  expect(cutIcons).toBe(0);

  // R145.32 (#5874 CL2.1): the list is short at this size, so the last row is reached by scrolling it; the center of
  // its label is then the label itself, and a click there selects the row.
  const list = page.locator('.review-levels-body');
  await list.hover();
  await page.mouse.wheel(0, 2000);
  await expect
    .poll(() => list.evaluate((l) => l.scrollHeight - l.clientHeight - l.scrollTop))
    .toBeLessThan(1);
  const row = page
    .locator('.review-row')
    .filter({ has: page.locator('.review-row-label') })
    .last();
  const box = (await row.locator('.review-row-label').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const hit = await row
    .locator('.review-row-label')
    .evaluate((l, at) => l.contains(document.elementFromPoint(at.x, at.y)), { x, y });
  expect(hit).toBe(true);
  await page.mouse.click(x, y);
  await expect(row).toHaveClass(/review-row-selected/);
});
