import { expect, test, type Page } from '@playwright/test';
import { nestedListsZip } from './nestedTablesFixture';

// NT7 (#4142 of #4119): every level of a nested table is edited in the Table window. The issue's payload (a variations
// component: sections, each with its options) is opened at a section's options; adding an option, editing its `state`
// and undoing redraw the canvas; a pending nested cell's link lands on it; the row menu of a nested row offers the
// same actions as level 1.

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
      name: 'nested-lists.zip',
      mimeType: 'application/zip',
      buffer: await nestedListsZip(),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page
    .locator('.tree-label', { hasText: /Variations/ })
    .first()
    .click();
}

/** The Table window, with the options of the "Color" section open in its second pane. */
async function openOptions(page: Page) {
  const win = page.locator('[data-window="table"]');
  if (!(await win.isVisible())) await page.locator('[data-strip-window="table"]').click();
  await expect(win).toBeVisible();
  const colorRow = win.locator('[data-level="0"] [data-row-id="V1"]');
  await colorRow.getByRole('button', { name: /2 rows/ }).click();
  await expect(win.locator('[data-level="1"] [data-row-id="O1"]')).toBeVisible();
  return win;
}

test('adding an option, editing its state and undoing redraw the canvas', async ({
  page,
}) => {
  await openProject(page);
  const win = await openOptions(page);
  const canvas = page.locator('.canvas-area canvas').first();
  const options = win.locator('[data-level="1"]');
  // The path names the section the options belong to.
  await expect(win.getByRole('navigation', { name: 'Path' })).toContainText('Color');

  const redrawn = (before: Buffer) =>
    expect
      .poll(async () => (await canvas.screenshot()).equals(before), { timeout: 5000 })
      .toBe(false);

  let before = await canvas.screenshot();
  await options.getByRole('button', { name: '+ Row' }).click();
  await expect(options.locator('[data-row-id]')).toHaveCount(3);
  const added = options.locator('[data-row-id]').nth(2);
  await added.getByRole('textbox').fill('Navy');
  await added.getByRole('textbox').blur();
  await redrawn(before);

  before = await canvas.screenshot();
  await added.getByRole('combobox').selectOption('selected');
  await redrawn(before);
  await expect(added.getByRole('combobox')).toHaveValue('selected');

  // Undo takes the state change back, then the text, then the row: one entry per gesture.
  before = await canvas.screenshot();
  await page.keyboard.press('Control+z');
  await redrawn(before);
  await expect(added.getByRole('combobox')).toHaveValue('');
  await page.keyboard.press('Control+z');
  await expect(added.getByRole('textbox')).toHaveValue('');
  await page.keyboard.press('Control+z');
  await expect(options.locator('[data-row-id]')).toHaveCount(2);
});

test('a pending nested cell is a link that opens the window at that cell', async ({
  page,
}) => {
  await openProject(page);
  const details = page.getByRole('region', { name: 'Details' });
  // `O3` (the "Size" section's option) has no required `value`: a pending item on a level-2 cell.
  const link = details.locator('.issue-link').first();
  await expect(link).toBeVisible();
  await expect(link).toContainText('Size');
  await link.click();
  const win = page.locator('[data-window="table"]');
  await expect(win).toBeVisible();
  const row = win.locator('[data-level="1"] [data-row-id="O3"]');
  await expect(row).toBeVisible();
  await expect(row.locator(':focus')).toHaveCount(1);
  await expect(win.getByRole('navigation', { name: 'Path' })).toContainText('Size');
});

test('the row menu of a nested row offers Cite and Comment', async ({ page }) => {
  await openProject(page);
  const win = await openOptions(page);
  await win
    .locator('[data-level="1"]')
    .getByRole('button', { name: 'Actions for row Black' })
    .click();
  // "Copy reference" is only offered in a folder (a zip has no project name); it is covered by BoundTableNested.test.tsx.
  await expect(page.getByRole('menuitem', { name: 'Cite in the comment' })).toBeVisible();
  await expect(
    page.getByRole('menuitem', { name: 'Comment', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Remove row' })).toBeEnabled();
});

test.describe('at the minimum window', () => {
  test.use({ viewport: { width: 900, height: 720 } });

  test('the path stays on one line and scrolls in its own box', async ({ page }) => {
    await openProject(page);
    const win = await openOptions(page);
    const path = win.getByRole('navigation', { name: 'Path' });
    await expect(path).toContainText('Color');
    // Make the path longer than the window: a long crumb must scroll, never wrap.
    await path.evaluate((el) => {
      const last = el.querySelector('.table-crumb-current');
      if (last) last.textContent = 'Row with a very long name '.repeat(8);
    });
    const box = await path.boundingBox();
    expect(box?.height ?? Infinity).toBeLessThanOrEqual(32);
    expect(await path.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
  });
});
