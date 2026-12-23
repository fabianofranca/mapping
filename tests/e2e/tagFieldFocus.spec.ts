import { expect, test } from '@playwright/test';
import { createProject, enterEdit } from './helpers';

// R146.28 (#5789): the list of the Tags field closes when the focus leaves the field, so it does not cover the
// fields below it.

test('the tag list closes when the focus leaves the field', async ({ page }) => {
  await createProject(page, 'Tag focus');
  await enterEdit(page);
  const host = page.locator('.canvas-host');
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page.getByRole('button', { name: 'Add to canvas: Note', exact: true }).click();
  await expect(host).toHaveAttribute('data-components', '1');
  const details = page.getByRole('region', { name: 'Details' });
  if (!(await details.isVisible())) await page.keyboard.press('Control+Shift+3');
  const tags = page.getByRole('combobox', { name: 'Tags' });
  await tags.click();
  await expect(tags).toHaveAttribute('aria-expanded', 'true');

  // Tab inside the field (its own options) keeps the list; leaving the field closes it.
  await tags.press('Tab');
  await expect(tags).toHaveAttribute('aria-expanded', 'true');
  await details.getByRole('textbox', { name: 'Title' }).click();
  await expect(tags).toHaveAttribute('aria-expanded', 'false');
});
