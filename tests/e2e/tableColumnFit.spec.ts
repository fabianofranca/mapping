import { expect, test, type Page } from '@playwright/test';
import { createProject, enterEdit } from './helpers';
import { filesFromZip, openFolderProject } from './projectFolder';

// A table column with no saved width is as wide as its content (decision 11 of #4118): no header
// label nor cell text of it is cut, measured with the font each one is drawn in (R93.7, R112.10).

/** The header labels and text controls of the open table that overflow their own box. */
async function cutTexts(page: Page): Promise<string[]> {
  const window = page.locator('[data-window="table"]');
  await expect(window.locator('.grid-head-label').first()).toBeVisible();
  return window.evaluate((el) =>
    [
      ...el.querySelectorAll<HTMLElement>(
        '.grid-head-label, input.input[type="text"], input.input:not([type])',
      ),
    ]
      .filter((n) => n.scrollWidth > n.clientWidth)
      .map(
        (n) =>
          `${n.getAttribute('aria-label') ?? n.textContent} ${n.clientWidth}/${n.scrollWidth}`,
      ),
  );
}

async function selectInTree(page: Page, name: string): Promise<void> {
  await page
    .locator('.tree-label', { hasText: new RegExp(`^${name}$`) })
    .first()
    .click();
}

for (const [marking, table] of [
  ['Form', 'attributes'],
  ['Register', 'parameters'],
] as const) {
  test(`the fitted columns of ${table} cut no text`, async ({ page }) => {
    await openFolderProject(page, {
      folder: 'fit-full',
      files: await filesFromZip('examples/full-example.zip'),
    });
    await enterEdit(page);
    await selectInTree(page, marking);
    await page
      .getByRole('region', { name: 'Details' })
      .getByRole('button', { name: 'Edit table' })
      .first()
      .click();
    expect(await cutTexts(page)).toEqual([]);
  });
}

test('a header with a column menu keeps its whole label', async ({ page }) => {
  await createProject(page, 'Fit');
  await enterEdit(page);
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page.getByRole('button', { name: 'Add to canvas: Note', exact: true }).click();
  await page.getByRole('button', { name: 'Edit table' }).first().click();
  const table = page.locator('[data-window="table"]');
  await table.getByRole('button', { name: '+ Row' }).click();
  await table.getByLabel('Key (Row 1)').fill('userId');
  expect(await cutTexts(page)).toEqual([]);
});
