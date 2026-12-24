import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createProject, enterEdit } from './helpers';

// TW3 (#4129): the Table window edits a table field of the selected marking, keeps a column width in
// `localStorage` (never in the project) and can be maximized over the canvas.

const WIDTHS_KEY = 'mapping.tableColumns';

async function openExample(page: Page, open: string[]): Promise<void> {
  await page.addInitScript((windows) => {
    // Only the first load seeds the open list: a reload keeps what the app wrote.
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('mapping.toolWindows', JSON.stringify({ open: windows }));
  }, open);
  await page.goto('/');
  await loadZip(page);
}

async function loadZip(page: Page): Promise<void> {
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'full-example.zip',
      mimeType: 'application/zip',
      buffer: readFileSync('examples/full-example.zip'),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
}

async function selectNavigation(page: Page): Promise<void> {
  await page
    .locator('.tree-label', { hasText: /^Navigation$/ })
    .first()
    .click();
}

async function selectRegister(page: Page): Promise<void> {
  await page
    .locator('.tree-label', { hasText: /^Register$/ })
    .first()
    .click();
}

async function selectForm(page: Page): Promise<void> {
  await page
    .locator('.tree-label', { hasText: /^Form$/ })
    .first()
    .click();
}

async function openTable(page: Page) {
  const win = page.locator('[data-window="table"]');
  // The open list survives a reload: click the strip only when the window is closed.
  if (!(await win.isVisible())) await page.locator('[data-strip-window="table"]').click();
  await expect(win).toBeVisible();
  return win;
}

test.describe('main flow at 1280x860', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test('a cell edit redraws the canvas', async ({ page }) => {
    await openExample(page, ['tree', 'details']);
    await selectForm(page);
    const win = await openTable(page);
    const canvas = page.locator('.canvas-area canvas').first();
    const before = await canvas.screenshot();
    const cell = win.locator('[data-row-id] [data-cell-value] input').first();
    await expect(cell).toBeVisible();
    // Emptying the required `name` cell of the `Form` class makes a pending item: the marking's
    // indicator is drawn on the canvas (no table field of the example is drawn as content).
    await cell.fill('');
    await cell.blur();
    await expect(cell).toHaveValue('');
    await expect
      .poll(async () => (await canvas.screenshot()).equals(before), { timeout: 5000 })
      .toBe(false);
  });

  test('a resized column keeps its width across a reload, outside the project', async ({
    page,
  }) => {
    await openExample(page, ['tree', 'details']);
    await selectRegister(page);
    const win = await openTable(page);
    const handle = win.getByRole('separator', { name: /^Width of column name/i });
    await expect(handle).toBeVisible();
    const start = Number(await handle.getAttribute('aria-valuenow'));
    const box = (await handle.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y, { steps: 4 });
    await page.mouse.move(x + 60, y, { steps: 4 });
    await page.mouse.up();
    const dragged = Number(await handle.getAttribute('aria-valuenow'));
    expect(dragged).toBeGreaterThan(start + 30);
    const stored = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? 'null') as unknown,
      WIDTHS_KEY,
    );
    const widths = (stored as { widths: Record<string, number> }).widths;
    const key = Object.keys(widths).find((k) => k.endsWith('/parameters/name'));
    expect(key).toBeDefined();
    expect(widths[key!]).toBe(dragged);

    await page.reload();
    await loadZip(page);
    await selectRegister(page);
    const again = await openTable(page);
    await expect(
      again.getByRole('separator', { name: /^Width of column name/i }),
    ).toHaveAttribute('aria-valuenow', String(dragged));
  });

  test('maximize gives the window the center and restore gives it back', async ({
    page,
  }) => {
    await openExample(page, ['tree', 'details']);
    await selectNavigation(page);
    const win = await openTable(page);
    const center = page.locator('.editor-center');
    const canvasArea = page.locator('.editor-center > .canvas-area');
    const before = (await win.boundingBox())!.height;
    await win.getByRole('button', { name: 'Maximize' }).click();
    await expect(center).toHaveClass(/is-bottom-maximized/);
    await expect
      .poll(async () => (await win.boundingBox())!.height)
      .toBeGreaterThan(before);
    expect((await canvasArea.boundingBox())!.height).toBeGreaterThanOrEqual(160);
    await win.getByRole('button', { name: 'Restore height' }).click();
    await expect(center).not.toHaveClass(/is-bottom-maximized/);
    await expect
      .poll(async () => Math.abs((await win.boundingBox())!.height - before))
      .toBeLessThanOrEqual(2);
  });
});

test.describe('Details summary of a table field at 1280x860', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test('Details shows one control per table; a click opens the window at the field', async ({
    page,
  }) => {
    await openExample(page, ['tree', 'details']);
    await selectForm(page);
    const details = page.getByRole('region', { name: 'Details' });
    const control = details.getByRole('button', {
      name: 'attributes: 1 row. Edit table',
    });
    await expect(control).toBeVisible();
    // No row name, and the cells are never edited in the Details.
    await expect(details.getByText('email', { exact: true })).toHaveCount(0);
    await expect(details.getByLabel('example (Row 1)')).toHaveCount(0);
    await expect(page.locator('[data-window="table"]')).toHaveCount(0);

    await control.click();
    const win = await openTable(page);
    const row = win.locator('[data-row-id="b4e15dbd-07a0-4e31-892d-8bbb66da9f7c"]');
    await expect(row).toBeVisible();
    await expect(control).toHaveClass(/is-shown/);
  });

  test('a pending-cell link opens the window at the cell and focuses it', async ({
    page,
  }) => {
    await openExample(page, ['tree', 'details']);
    await selectForm(page);
    const details = page.getByRole('region', { name: 'Details' });
    // A new row has its required `name` and `type` cells empty: a pending item.
    await details.getByRole('button', { name: 'Edit table' }).click();
    const win = await openTable(page);
    await win.getByRole('button', { name: '+ Row' }).click();
    await expect(win.locator('[data-row-id]')).toHaveCount(2);
    // Moves the focus out of the window: the link must bring it back to the cell.
    await details.getByRole('button', { name: 'Edit table' }).focus();
    const link = details.locator('.issue-link').first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(win).toBeVisible();
    const focused = win.locator('[data-row-id] :focus');
    await expect(focused).toHaveCount(1);
    await expect(focused).toHaveAttribute('aria-label', 'name (Row 2)');
  });
});

test.describe('narrow window at 900x720', () => {
  test.use({ viewport: { width: 900, height: 720 } });

  test('the Table header stays on one line and its title is visible', async ({
    page,
  }) => {
    await openExample(page, ['tree', 'details']);
    await selectNavigation(page);
    const win = await openTable(page);
    await expect(win.getByRole('heading', { name: 'Table' })).toBeVisible();
    const header = win.locator('.tool-window-head').first();
    await expect(header).toBeVisible();
    const tops = await header.evaluate((el) => {
      const rects = [...el.querySelectorAll<HTMLElement>('button, h2')]
        .map((c) => c.getBoundingClientRect())
        .filter((r) => r.width > 0);
      return {
        tops: rects.map((r) => r.top),
        height: el.getBoundingClientRect().height,
      };
    });
    expect(tops.tops.length).toBeGreaterThan(1);
    expect(Math.max(...tops.tops) - Math.min(...tops.tops)).toBeLessThanOrEqual(4);
    // One line: as tall as the Incomplete window's header.
    await page.locator('[data-strip-window="incomplete"]').click();
    const other = page.locator('[data-window="incomplete"] .tool-window-head').first();
    await expect(other).toBeVisible();
    const otherHeight = (await other.boundingBox())!.height;
    expect(Math.abs(tops.height - otherHeight)).toBeLessThanOrEqual(2);
  });
});

// Stage #5789, decisions 20, 54 and 55: the empty-canvas message leaves with a note, and a yes/no
// cell shows only its checkbox, with the whole cell as its target.
test.describe('yes/no column at 1280x860', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test('a note takes the empty-canvas message away; its yes/no cell is only a checkbox', async ({
    page,
  }) => {
    await createProject(page, 'Yes no');
    await enterEdit(page);
    await expect(page.locator('.canvas-empty')).toBeVisible();
    await page.keyboard.press('Control+Shift+9');
    await page.getByRole('tab', { name: 'Palette' }).click();
    await page.getByRole('button', { name: 'Add to canvas: Note', exact: true }).click();
    await expect(page.locator('.canvas-empty')).toHaveCount(0);

    const win = await openTable(page);
    await win.getByRole('button', { name: '+ Row' }).click();
    await win.getByRole('button', { name: '+ Column' }).click();
    const rowHeight = () =>
      win
        .locator('.grid-row:not(.grid-head)')
        .first()
        .evaluate((e) => e.clientHeight);
    const before = await rowHeight();
    await win
      .getByRole('button', { name: /^Column .* actions$/ })
      .last()
      .click();
    await page.getByRole('menuitemcheckbox', { name: /Type: Yes\/no/ }).click();

    const box = win.getByRole('checkbox');
    const cell = win.locator('.grid-cell-value', { has: page.getByRole('checkbox') });
    // The name is there for screen readers only: the checkbox is all that is seen.
    await expect(box).toHaveAccessibleName(/Row 1/);
    const hidden = (await cell.locator('.visually-hidden').boundingBox())!;
    expect(hidden.width).toBeLessThanOrEqual(1);
    expect(await rowHeight()).toBe(before);
    const size = (await cell.boundingBox())!;
    await cell.click({ position: { x: size.width - 4, y: size.height / 2 } });
    await expect(box).toBeChecked();
  });
});
