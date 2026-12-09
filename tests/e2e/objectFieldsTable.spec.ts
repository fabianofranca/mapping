import { expect, test, type Page } from '@playwright/test';
import { objectTableZip } from './objectFieldsTableFixture';

// OB7 (#4581 of #4557): the Table window over a table with `object` columns. The `price` cell is a read-only summary;
// selecting a row opens the side pane, where `price.amount` is edited and Undo restores it in one step; the `chips`
// table inside the `filters` object is the next level; a pending subfield's link lands on the row with the pane open.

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
      name: 'object-table.zip',
      mimeType: 'application/zip',
      buffer: await objectTableZip(),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page
    .locator('.tree-label', { hasText: /Catalog/ })
    .first()
    .click();
}

/** The Table window, opened from its strip when it is closed. */
async function openTable(page: Page) {
  const win = page.locator('[data-window="table"]');
  if (!(await win.isVisible())) await page.locator('[data-strip-window="table"]').click();
  await expect(win).toBeVisible();
  return win;
}

test('the price cell is a summary; the side pane edits price.amount and Undo restores it', async ({
  page,
}) => {
  await openProject(page);
  const win = await openTable(page);
  const cell = win.locator('[data-row-id="R1"] [data-focus="items:R1:price"]');
  await expect(cell).toContainText('amount: 3');
  await expect(cell.locator('input')).toHaveCount(0);

  await win.locator('[data-row-id="R1"] input').first().click();
  const pane = win.getByRole('complementary', { name: 'Object fields of Hat' });
  const amount = pane.getByLabel('amount', { exact: true });
  await expect(amount).toHaveValue('3');
  await amount.fill('9');
  await amount.press('Tab');
  await expect(cell).toContainText('amount: 9');

  await page.keyboard.press('Control+z');
  await expect(cell).toContainText('amount: 3');
  await expect(amount).toHaveValue('3');
});

test('chips inside the filters object is the next level of the window', async ({
  page,
}) => {
  await openProject(page);
  const win = await openTable(page);
  await win.locator('[data-row-id="R1"] input').first().click();
  const next = win.locator('[data-level="1"]');
  await expect(next.locator('[data-row-id]')).toHaveCount(2);
  await expect(win.getByRole('navigation', { name: 'Path' })).toContainText(
    'filters › chips',
  );
});

test('a pending subfield link lands on the row with the pane open at the subfield', async ({
  page,
}) => {
  await openProject(page);
  const details = page.getByRole('region', { name: 'Details' });
  // "Cap" has no `price.amount`: a pending item inside its row.
  const link = details.locator('.issue-link').first();
  await expect(link).toBeVisible();
  await link.click();
  const win = page.locator('[data-window="table"]');
  await expect(win.locator('[data-row-id="R2"].is-current-row')).toHaveCount(1);
  const amount = win
    .getByRole('complementary', { name: 'Object fields of Cap' })
    .getByLabel('amount', { exact: true });
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
});
