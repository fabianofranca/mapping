import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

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
    await selectNavigation(page);
    const win = await openTable(page);
    const canvas = page.locator('.canvas-area canvas').first();
    const before = await canvas.screenshot();
    const cell = win.locator('[data-row-id] [data-cell-value] input').first();
    await expect(cell).toBeVisible();
    await cell.fill('Zebra quartz');
    await cell.blur();
    await expect(cell).toHaveValue('Zebra quartz');
    await expect
      .poll(async () => (await canvas.screenshot()).equals(before), { timeout: 5000 })
      .toBe(false);
  });

  test('a resized column keeps its width across a reload, outside the project', async ({
    page,
  }) => {
    await openExample(page, ['tree', 'details']);
    await selectNavigation(page);
    const win = await openTable(page);
    const handle = win.getByRole('separator', { name: /^Width of column Label/i });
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
    const key = Object.keys(widths).find((k) => k.endsWith('/items/label'));
    expect(key).toBeDefined();
    expect(widths[key!]).toBe(dragged);

    await page.reload();
    await loadZip(page);
    await selectNavigation(page);
    const again = await openTable(page);
    await expect(
      again.getByRole('separator', { name: /^Width of column Label/i }),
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

test.describe('narrow window at 900x720', () => {
  test.use({ viewport: { width: 900, height: 720 } });

  test('the Table header stays on one line and its tab is visible', async ({ page }) => {
    await openExample(page, ['tree', 'details']);
    await selectNavigation(page);
    const win = await openTable(page);
    const tab = page.getByRole('tab', { name: 'Table' });
    await expect(tab).toBeVisible();
    const header = win.locator('.tool-window-head').first();
    await expect(header).toBeVisible();
    const tops = await header.evaluate((el) => {
      const rects = [...el.querySelectorAll<HTMLElement>('button, [role=tab]')]
        .map((c) => c.getBoundingClientRect())
        .filter((r) => r.width > 0);
      return {
        tops: rects.map((r) => r.top),
        height: el.getBoundingClientRect().height,
      };
    });
    expect(tops.tops.length).toBeGreaterThan(1);
    expect(Math.max(...tops.tops) - Math.min(...tops.tops)).toBeLessThanOrEqual(4);
    // One line: as tall as the List window's header.
    await page.locator('[data-strip-window="list"]').click();
    const list = page.locator('[data-window="list"] .tool-window-head').first();
    await expect(list).toBeVisible();
    const listHeight = (await list.boundingBox())!.height;
    expect(Math.abs(tops.height - listHeight)).toBeLessThanOrEqual(2);
  });
});
