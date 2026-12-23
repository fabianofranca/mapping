import { expect, test, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { createPage, serialize, type Project } from '../../src/model';
import { scenarioProject } from '../model/scenarioProject';

// Stage #4262 (LW1, LW2): on a page with thousands of rows Incomplete draws only the rows in view (`data-rows`
// counts every row, headers included, and `data-drawn` the ones in the DOM). Tab, a focused row and a page
// switch keep working as on a small page.

test.use({ viewport: { width: 1280, height: 860 } });

/** The most rows the table may have in the DOM: the window plus its overscan and the focused row. */
const DRAWN_MAX = 80;
const SECOND_PAGE = 'PG2';

/**
 * Two pages of about 3,000 markings each (60 containers of 100 markings, half of them on the second page,
 * only background colors) whose annotations are typed by a specialization that is not in the project:
 * every one is a pending item (`unknown-type`) for the Incomplete window.
 */
async function buildPendingProject(): Promise<Buffer> {
  const base = scenarioProject({ size: 6000, arrows: 0, backgrounds: true });
  const pending: Project = createPage(
    {
      ...base,
      containers: base.containers.map((c, i) =>
        i % 2 === 1 ? { ...c, pageId: SECOND_PAGE } : c,
      ),
      annotations: base.annotations.map((a) => ({
        ...a,
        type: { specId: 'ghost', typeId: 'gone' },
        values: {},
        entries: [],
      })),
    },
    { id: SECOND_PAGE, name: 'Second' },
  );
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

/** The Incomplete table and its own scroller. */
const incompleteTable = (page: Page) =>
  page.locator('[data-window="incomplete"] table.incomplete-table');
const incompleteScroller = (page: Page) =>
  page.locator('[data-window="incomplete"] .list-scroll');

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

let pendingZip: Buffer;
test.beforeAll(async () => {
  pendingZip = await buildPendingProject();
});

test('Incomplete: thousands of pending items keep a small window, Tab and a page switch work, and the last row goes to its annotation', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openProject(page, pendingZip);
  await page.keyboard.press('Control+Shift+Digit5');
  const table = incompleteTable(page);
  const scroll = incompleteScroller(page);

  // 1. At open the window knows its thousands of rows and draws a few dozen.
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
  await expect.poll(() => table.locator('tr.list-row').count()).toBeGreaterThan(5);
  const firstWindow = new Set(
    await table
      .locator('tr[data-row]')
      .evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.row ?? '')),
  );
  const lastInView = await table.evaluate((el) => {
    const view = (el.closest('.list-scroll') as HTMLElement).getBoundingClientRect();
    const rows = [...el.querySelectorAll<HTMLElement>('tr.list-row')];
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

  // 4. After a page switch the rows are the second page's, again with a small window.
  await page.getByRole('button', { name: /^Page:/ }).click();
  await page.getByRole('option', { name: /Second/ }).click();
  await expect(page.getByRole('button', { name: /^Page: Second/ })).toBeVisible();
  expect(await numberAttr(table, 'data-rows')).toBeGreaterThan(1000);
  await expect.poll(() => numberAttr(table, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);
  await expect.poll(() => table.locator(`tr[data-row="${lastInView}"]`).count()).toBe(0);

  // 5. The last row's button goes to its annotation: the Details window opens on it.
  await expect
    .poll(async () => {
      await scroll.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      return endsFlush(table);
    })
    .toBe(true);
  const last = table.locator('tr.list-row').last();
  const name = (await last.locator('.list-annotation-name').innerText()).trim();
  expect(name).not.toBe('');
  await last.locator('button.list-marking').click();
  const details = page.locator('[data-window="details"]');
  await expect(details).toBeVisible();
  await expect(details).toContainText(name);
});

test('Incomplete: a focused row that leaves the window keeps focus off `body`', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openProject(page, pendingZip);
  await page.keyboard.press('Control+Shift+Digit5');
  const table = incompleteTable(page);
  const scroll = incompleteScroller(page);
  await expect.poll(() => table.locator('tr.list-row').count()).toBeGreaterThan(5);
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
    // Let the window follow the scroll before looking at it: the drawn rows cover the view. (The rows are
    // measured as they are drawn, so the scroll position may be anchored a little away from `top`.)
    await expect
      .poll(() =>
        scroll.evaluate((el) => {
          const view = el.getBoundingClientRect();
          const rows = [...el.querySelectorAll('tr.list-row')].map((r) =>
            r.getBoundingClientRect(),
          );
          return (
            rows.some((r) => r.top <= view.top + 60) &&
            rows.some((r) => r.bottom >= view.bottom - 60)
          );
        }),
      )
      .toBe(true);
  };

  // In the middle of the page, focus the first row in view, then scroll away by the wheel's way (no key).
  await scrollTo(20_000);
  const inView = await table.evaluate((el) => {
    const view = (el.closest('.list-scroll') as HTMLElement).getBoundingClientRect();
    const rows = [...el.querySelectorAll<HTMLElement>('tr.list-row')];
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
