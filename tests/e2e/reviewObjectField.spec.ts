import { expect, test, type Locator, type Page } from '@playwright/test';
import { objectsReviewZip } from './objectFieldsFixture';

// R111.9 (#4557): in the review, a changed object field keeps the Details grid (each inner label beside its control)
// and marks the changed inner field and the section with the warning background and the left bar.

test.use({ viewport: { width: 1280, height: 860 } });

async function openReview(page: Page): Promise<Locator> {
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'objects.zip',
      mimeType: 'application/zip',
      buffer: await objectsReviewZip(),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  for (const key of ['Digit1', 'Digit3', 'Digit7']) {
    await page.keyboard.press(`Control+Shift+${key}`);
  }
  await page
    .getByRole('button', { name: /^(Review|Continue)/ })
    .first()
    .click();
  await page
    .locator('.tree-label', { hasText: /Avatar/ })
    .first()
    .click();
  return page.getByRole('region', { name: 'Details' });
}

const leftBar = (el: Locator) =>
  el.evaluate((node) => parseFloat(getComputedStyle(node).borderLeftWidth));

async function box(el: Locator) {
  const found = await el.boundingBox();
  if (!found) throw new Error('not drawn');
  return found;
}

test('a changed object field keeps the grid and marks the field and its section', async ({
  page,
}) => {
  const details = await openReview(page);
  const head = details.locator('.field-group-head[data-field="variant"]');
  const url = details.locator('.props-value[data-field="variant.url"]');
  await expect(url).toBeVisible();

  for (const key of ['variant.kind', 'variant.url']) {
    const value = details.locator(`.props-value[data-field="${key}"]`);
    const label = value.locator(
      'xpath=preceding-sibling::*[contains(@class, "props-label")][1]',
    );
    const [l, v] = [await box(label), await box(value)];
    expect(Math.abs(l.y - v.y), key).toBeLessThan(l.height);
    expect(l.x, key).toBeLessThan(v.x);
  }
  expect(await leftBar(url)).toBeGreaterThan(0);
  expect(await leftBar(head)).toBeGreaterThan(0);
  expect(await leftBar(details.locator('.props-value[data-field="variant.kind"]'))).toBe(
    0,
  );

  // A click on the changed cell shows the previous value, under the section header.
  await url.click({ position: { x: 4, y: 4 } });
  await expect(head.locator('[data-field-change-panel]')).toContainText('avatar.png');
});
