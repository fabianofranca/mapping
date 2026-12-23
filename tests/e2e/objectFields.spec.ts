import { expect, test, type Page } from '@playwright/test';
import { objectsZip } from './objectFieldsFixture';

// OB6 (#4580 of #4557): an `object` field is a section in Details. Picking `photo` in the polymorphic `variant` shows
// its required `url` as a pending item; filling it clears the item; Undo restores the object in one step; a subfield
// has its own actions menu.

test.use({ viewport: { width: 1280, height: 860 } });

async function openProject(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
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
      buffer: await objectsZip(),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page
    .locator('.tree-label', { hasText: /Avatar/ })
    .first()
    .click();
}

test('the object is a section; photo shows url as pending, filling it clears it, Undo restores', async ({
  page,
}) => {
  await openProject(page);
  const toggle = page.getByRole('button', { name: 'Show or hide variant' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByLabel('label', { exact: true })).toBeVisible();
  await expect(page.getByLabel('url', { exact: true })).toHaveCount(0);

  await page
    .getByRole('group', { name: 'kind' })
    .getByRole('button', { name: 'photo' })
    .click();
  const url = page.getByLabel('url', { exact: true });
  await expect(url).toBeVisible();
  await expect(url).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('label', { exact: true })).toHaveCount(0);

  await url.fill('http://x/y.png');
  await url.press('Tab');
  await expect(url).not.toHaveAttribute('aria-invalid', 'true');

  // Undo the url, then the kind: the object is back to `initial` with its `label`.
  await page.keyboard.press('Control+z');
  await expect(url).toHaveValue('');
  await page.keyboard.press('Control+z');
  await expect(page.getByLabel('label', { exact: true })).toBeVisible();
});

test('a subfield has its own actions menu (cite, comment)', async ({ page }) => {
  await openProject(page);
  // "Copy reference" is only offered in a folder (a zip has no project name); the address is covered by the model tests.
  await page.getByRole('button', { name: 'Actions for field label' }).click();
  await expect(page.getByRole('menuitem', { name: 'Cite in the comment' })).toBeVisible();
  await expect(
    page.getByRole('menuitem', { name: 'Comment', exact: true }),
  ).toBeVisible();
});
