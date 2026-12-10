import { expect, test, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { createPage, serialize, type Project } from '../../src/model';
import { scenarioProject } from '../model/scenarioProject';

// Stage #4083 (LP2): on a page with thousands of rows the Marking tree draws only the rows in view
// (`data-rows` counts every row, `data-drawn` the ones in the DOM). Tab, Locate and the scroll to a
// selection made elsewhere (the List) keep working as on a small page.

test.use({ viewport: { width: 1280, height: 860 } });

/** The most rows the tree may have in the DOM: the window plus its overscan and the focused row. */
const DRAWN_MAX = 80;
const SECOND_PAGE = 'PG2';

interface Built {
  readonly zip: Buffer;
  /** A marking far down the first page. */
  readonly far: string;
}

/**
 * Two pages of about 3,000 rows each: 60 containers of 100 markings, half of them on the second page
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

/** The List's own scroller (the Tree's is the body of its window). */
const listScroller = (page: Page) => page.locator('[data-window="list"] .list-scroll');

/** Whether the rows drawn in the List cover its view (the window has caught up with the scroll). */
const listCoversView = (scroll: Locator) =>
  scroll.evaluate((el) => {
    const view = el.getBoundingClientRect();
    const rows = [...el.querySelectorAll<HTMLElement>('tr[data-row]')].map((r) =>
      r.getBoundingClientRect(),
    );
    return (
      rows.length > 0 &&
      Math.min(...rows.map((r) => r.top)) <= view.top &&
      Math.max(...rows.map((r) => r.bottom)) >= view.bottom
    );
  });

/**
 * The List draws only the rows in view (stage #4262): scrolls its scroller to the end and then up a page at
 * a time (the far row is near the end), until `row` is drawn. It scrolls again only once the window has
 * caught up with the last scroll.
 */
async function scrollListUntilDrawn(page: Page, row: Locator): Promise<void> {
  const scroll = listScroller(page);
  let atEnd = false;
  await expect
    .poll(
      async () => {
        if ((await row.count()) > 0) return true;
        if (!atEnd) {
          atEnd = true;
          await scroll.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
          });
        } else if (await listCoversView(scroll)) {
          await scroll.evaluate((el) => {
            el.scrollTop -= el.clientHeight * 0.8;
          });
        }
        return false;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
}

const numberAttr = async (list: Locator, name: string) =>
  Number(await list.getAttribute(name));

/** The Tree's own scroller: the body of its window. */
const scroller = (page: Page) => page.locator('[data-window="tree"] [data-window-body]');

let built: Built;
test.beforeAll(async () => {
  built = await buildProject();
});

test('a page of thousands of rows keeps the Tree window small, and Tab, the List and Locate work', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openProject(page, built.zip);
  const list = page.locator('ul.tree');
  const body = scroller(page);

  // 1. At open the tree knows its 3,000 rows and draws a few dozen.
  await expect(list).toBeVisible();
  expect(await numberAttr(list, 'data-rows')).toBeGreaterThanOrEqual(3000);
  await expect.poll(() => numberAttr(list, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // 2. Scrolled to the end, the last row is drawn and the window is still small.
  await body.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(async () =>
      list.evaluate((ul) => {
        const last = ul.lastElementChild as HTMLElement | null;
        // No spacer after the last row: it is a row, and it ends where the list ends.
        return (
          last !== null &&
          last.dataset.key !== undefined &&
          Math.abs(
            last.getBoundingClientRect().bottom - ul.getBoundingClientRect().bottom,
          ) < 1
        );
      }),
    )
    .toBe(true);
  expect(await numberAttr(list, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // 3. Tab from the last row in view walks past the first window; focus stays on a row.
  await body.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect.poll(() => list.locator('li[data-key]').count()).toBeGreaterThan(10);
  const firstWindow = new Set(
    await list
      .locator('li[data-key]')
      .evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.key ?? '')),
  );
  const lastInView = await list.evaluate((ul) => {
    const view = (
      ul.closest('[data-window-body]') as HTMLElement
    ).getBoundingClientRect();
    const rows = [...ul.querySelectorAll<HTMLElement>(':scope > li[data-key]')];
    const visible = rows.filter((r) => r.getBoundingClientRect().bottom <= view.bottom);
    return visible.at(-1)?.dataset.key ?? '';
  });
  await list.locator(`li[data-key="${lastInView}"] .tree-item`).focus();
  let walked = false;
  for (let i = 0; i < 90 && !walked; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const el = document.activeElement;
      return {
        onBody: el === document.body,
        row: el?.closest('ul.tree li[data-key]')?.getAttribute('data-key') ?? null,
      };
    });
    expect(at.onBody).toBe(false);
    if (at.row !== null && !firstWindow.has(at.row)) walked = true;
  }
  expect(walked).toBe(true);
  expect(await numberAttr(list, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // 4. A marking selected far down the page in the List window shows up in the Tree as the current row.
  await page.keyboard.press('Control+Shift+Digit4');
  const farRow = page.locator(`tr[data-marking="${built.far}"]`).first();
  await scrollListUntilDrawn(page, farRow);
  await farRow.click();
  const current = list.locator('[aria-current="true"]');
  await expect(current).toHaveCount(1);
  await expect(current).toBeInViewport();
  expect(await numberAttr(list, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // 5. Locate focuses it, even after the Tree was scrolled away from it.
  await body.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect.poll(() => list.locator('[aria-current="true"]').count()).toBe(0);
  await page.getByRole('button', { name: 'Locate the selection in the tree' }).click();
  await expect(list.locator('[aria-current="true"]')).toBeFocused();
  expect(await numberAttr(list, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);

  // 6. After a page switch the Tree is the second page's, again with a small window.
  await page.getByRole('button', { name: /^Page:/ }).click();
  await page.getByRole('option', { name: /Second/ }).click();
  await expect(page.getByRole('button', { name: /^Page: Second/ })).toBeVisible();
  expect(await numberAttr(list, 'data-rows')).toBeGreaterThanOrEqual(3000);
  await expect.poll(() => numberAttr(list, 'data-drawn')).toBeLessThanOrEqual(DRAWN_MAX);
});
