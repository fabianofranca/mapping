import { expect, test, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { createPage, serialize, type Project } from '../../src/model';
import { scenarioProject } from '../model/scenarioProject';

// Stage #4262 (LW1, LW2): on a page with thousands of rows the List draws only the rows in view (`data-rows`
// counts every row, headers included, and `data-drawn` the ones in the DOM). Tab, the selection made in the
// Tree and a page switch keep working as on a small page.

test.use({ viewport: { width: 1280, height: 860 } });

/** The most rows the table may have in the DOM: the window plus its overscan and the focused row. */
const DRAWN_MAX = 80;
const SECOND_PAGE = 'PG2';

interface Built {
  readonly zip: Buffer;
  /** A marking far down the first page. */
  readonly far: string;
}

/**
 * Two pages of about 3,000 markings each: 60 containers of 100 markings, half of them on the second page
 * (no image files, only background colors).
 */
async function buildProject(): Promise<Built> {
  const base = scenarioProject({ size: 6000, arrows: 0, backgrounds: true });
  const paged: Project = createPage(
    {
      ...base,
      containers: base.containers.map((c, i) =>
        i % 2 === 1 ? { ...c, pageId: SECOND_PAGE } : c,
      ),
    },
    { id: SECOND_PAGE, name: 'Second' },
  );
  const first = new Set(
    paged.containers.filter((c) => c.pageId !== SECOND_PAGE).map((c) => c.id),
  );
  const far = [...paged.markings]
    .reverse()
    .find((m) => m.containerId && first.has(m.containerId));
  if (!far) throw new Error('no marking on the first page');
  const zip = new JSZip();
  zip.file('mapping.json', serialize(paged));
  return { zip: await zip.generateAsync({ type: 'nodebuffer' }), far: far.id };
}

/**
 * One page of about 3,000 markings whose annotations are typed by a specialization that is not in the
 * project: every one is a pending item (`unknown-type`) for the Incomplete window.
 */
async function buildPendingProject(): Promise<Buffer> {
  const base = scenarioProject({ size: 3000, arrows: 0, backgrounds: true });
  const pending: Project = {
    ...base,
    annotations: base.annotations.map((a) => ({
      ...a,
      type: { specId: 'ghost', typeId: 'gone' },
      values: {},
      entries: [],
    })),
  };
  const zip = new JSZip();
  zip.file('mapping.json', serialize(pending));
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function openProject(page: Page, zip: Buffer): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      'mapping.toolWindows',
      JSON.stringify({ open: ['tree', 'details'], left: 300, right: 300 }),
    );
  });
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({ name: 'large.zip', mimeType: 'application/zip', buffer: zip });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
}

const numberAttr = async (el: Locator, name: string) =>
  Number(await el.getAttribute(name));

/** The List's table and its own scroller. */
const listTable = (page: Page) => page.locator('[data-window="list"] table.list-table');
const listScroller = (page: Page) => page.locator('[data-window="list"] .list-scroll');

/** Where the table's rows end: the last drawn row is a data row and ends where the table ends. */
const endsFlush = (table: Locator) =>
  table.evaluate((el) => {
    const last = el.lastElementChild as HTMLElement | null;
    const row = last?.lastElementChild as HTMLElement | null;
    // No spacer after the last row: it is a row, and it ends where the table ends.
    return (
      last !== null &&
      !last.classList.contains('list-spacer') &&
      row?.dataset.row !== undefined &&
      Math.abs(row.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom) < 1
    );
  });

let built: Built;
let pendingZip: Buffer;
test.beforeAll(async () => {
  built = await buildProject();
  pendingZip = await buildPendingProject();
});

test('List: a page of thousands of rows keeps the List window small, and Tab, the Tree selection and a page switch work', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openProject(page, built.zip);
  await page.keyboard.press('Control+Shift+Digit4');
  const table = listTable(page);
  const scroll = listScroller(page);

  // 1. At open the List knows its thousands of rows and draws a few dozen.
  await expect(table).toBeVisible();
  expect(await numberAttr(table, 'data-rows')).toBeGreaterThan(1000);
  await expect.poll(() => numberAttr(table, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // 2. Scrolled to the end, the last row is drawn, flush with the table's end, and the window is still small.
  await expect
    .poll(async () => {
      await scroll.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      return endsFlush(table);
    })
    .toBe(true);
  expect(await numberAttr(table, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // 3. Tab from the last row in view walks past the first window; focus never falls to `body`.
  await scroll.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect.poll(() => table.locator('tr[data-marking]').count()).toBeGreaterThan(5);
  const firstWindow = new Set(
    await table
      .locator('tr[data-row]')
      .evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.row ?? '')),
  );
  const lastInView = await table.evaluate((el) => {
    const view = (el.closest('.list-scroll') as HTMLElement).getBoundingClientRect();
    const rows = [...el.querySelectorAll<HTMLElement>('tr[data-marking]')];
    const visible = rows.filter((r) => r.getBoundingClientRect().bottom <= view.bottom);
    return visible.at(-1)?.dataset.row ?? '';
  });
  await table.locator(`tr[data-row="${lastInView}"] button.list-marking`).focus();
  let walked = false;
  for (let i = 0; i < 120 && !walked; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const el = document.activeElement;
      return {
        onBody: el === document.body,
        row:
          el?.closest('table.list-table tr[data-row]')?.getAttribute('data-row') ?? null,
      };
    });
    expect(at.onBody).toBe(false);
    if (at.row !== null && !firstWindow.has(at.row)) walked = true;
  }
  expect(walked).toBe(true);
  expect(await numberAttr(table, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // 4. A marking selected far down the page through the Tree brings the List's row into view.
  await scroll.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect
    .poll(() => table.locator(`tr[data-marking="${built.far}"]`).count())
    .toBe(0);
  const treeBody = page.locator('[data-window="tree"] [data-window-body]');
  const treeRow = page.locator(`ul.tree li[data-key="marking:${built.far}"]`);
  // The far marking is the last row of the Tree: scroll to the end until the window draws it.
  await expect
    .poll(async () => {
      await treeBody.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      return (await treeRow.count()) > 0;
    })
    .toBe(true);
  await treeRow.locator('.tree-item').click();
  const selected = table.locator(`tr[data-marking="${built.far}"][data-selected]`);
  await expect(selected).toHaveCount(1);
  await expect(selected).toBeInViewport();
  expect(await numberAttr(table, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // 5. After a page switch the List is the second page's, again with a small window.
  await page.getByRole('button', { name: /^Page:/ }).click();
  await page.getByRole('option', { name: /Second/ }).click();
  await expect(page.getByRole('button', { name: /^Page: Second/ })).toBeVisible();
  expect(await numberAttr(table, 'data-rows')).toBeGreaterThan(1000);
  await expect.poll(() => numberAttr(table, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);
});

test('List: a focused row that leaves the window keeps focus off `body`', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openProject(page, built.zip);
  await page.keyboard.press('Control+Shift+Digit4');
  const table = listTable(page);
  const scroll = listScroller(page);
  await expect.poll(() => table.locator('tr[data-marking]').count()).toBeGreaterThan(5);

  /** The row that has focus, and whether it is still in the DOM. */
  const focusRow = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      const row = el?.closest('table.list-table tr[data-row]') ?? null;
      return {
        onBody: el === document.body,
        key: row?.getAttribute('data-row') ?? null,
      };
    });
  const scrollTo = async (top: number) => {
    await scroll.evaluate((el, y) => {
      el.scrollTop = y;
    }, top);
    // Let the window follow the scroll before looking at it.
    await expect.poll(() => scroll.evaluate((el) => Math.round(el.scrollTop))).toBe(top);
  };

  // In the middle of the page, focus the first row in view, then scroll away by the wheel's way (no key).
  await scrollTo(20_000);
  const inView = await table.evaluate((el) => {
    const view = (el.closest('.list-scroll') as HTMLElement).getBoundingClientRect();
    const rows = [...el.querySelectorAll<HTMLElement>('tr[data-marking]')];
    return (
      rows.find((r) => r.getBoundingClientRect().top >= view.top + 60)?.dataset.row ?? ''
    );
  });
  expect(inView).not.toBe('');
  await table.locator(`tr[data-row="${inView}"] button.list-marking`).focus();

  // Far below it: the focused row is above the window and stays drawn, with focus on it.
  await scrollTo(60_000);
  await expect.poll(() => table.locator(`tr[data-row="${inView}"]`).count()).toBe(1);
  expect(await focusRow()).toEqual({ onBody: false, key: inView });
  expect(await numberAttr(table, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // Far above it: the focused row is below the window and stays drawn, with focus on it.
  await scrollTo(0);
  await expect.poll(() => table.locator(`tr[data-row="${inView}"]`).count()).toBe(1);
  expect(await focusRow()).toEqual({ onBody: false, key: inView });
  expect(await numberAttr(table, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // Back at the row: it is part of the window again and still has focus.
  await scrollTo(20_000);
  expect(await focusRow()).toEqual({ onBody: false, key: inView });
});

test('Incomplete: thousands of pending items keep a small window, the last row is reachable and goes to its annotation', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openProject(page, pendingZip);
  await page.keyboard.press('Control+Shift+Digit5');
  const table = page.locator('[data-window="incomplete"] table.incomplete-table');
  const scroll = page.locator('[data-window="incomplete"] .list-scroll');
  await expect(table).toBeVisible();
  expect(await numberAttr(table, 'data-rows')).toBeGreaterThan(1000);
  await expect.poll(() => numberAttr(table, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // Scrolled to the end the last row is drawn, flush with the table's end, and the window is still small.
  await expect
    .poll(async () => {
      await scroll.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      return endsFlush(table);
    })
    .toBe(true);
  expect(await numberAttr(table, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // Its button goes to the annotation: the Details window opens on it.
  const last = table.locator('tr.list-row').last();
  const name = (await last.locator('.list-annotation-name').innerText()).trim();
  expect(name).not.toBe('');
  await last.locator('button.list-marking').click();
  const details = page.locator('[data-window="details"]');
  await expect(details).toBeVisible();
  await expect(details).toContainText(name);
});
