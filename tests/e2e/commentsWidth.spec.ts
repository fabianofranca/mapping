import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

// Comments window (#734, CL1): no horizontal bar, with the ⋯ of each row whole and the status
// badge inside the cell, from 887 px (1591 × 1052) down to the narrow 900 × 720 window, where
// Msgs and When disappear and By shows only the avatar. Tree, Layers and Details stay open.

const EXAMPLE_ZIP = 'examples/full-example.zip';
const FIRST_THREAD = 'comments/5d0e8a41-2c7b-4f1e-9a63-b8c1d4e7f902.json';

/** The example with a 4th open conversation (copy of the first, long anchor and unread). */
async function exampleWithFourThreads(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(readFileSync(EXAMPLE_ZIP));
  const first = JSON.parse(await zip.file(FIRST_THREAD)!.async('string')) as {
    id: string;
    messages: { id: string }[];
  };
  const id = '7a1d3c52-9e04-4b86-8c2f-3d5e6f7a8b90';
  first.id = id;
  first.messages[0]!.id = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
  zip.file(`comments/${id}.json`, JSON.stringify(first));
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function openComments(
  page: Page,
  status: 'All' | 'Resolved',
  buffer: Buffer = readFileSync(EXAMPLE_ZIP),
): Promise<void> {
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({ name: 'full-example.zip', mimeType: 'application/zip', buffer });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  for (const n of ['1', '2', '3', '0']) await page.keyboard.press(`Control+Shift+${n}`);
  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption({
    label: status,
  });
  await expect(page.locator('.comments-row').first()).toBeVisible();
}

async function expectInside(inner: Locator, outer: Locator): Promise<void> {
  const o = await outer.boundingBox();
  const i = await inner.boundingBox();
  if (!o || !i) throw new Error('element without a box');
  expect(i.x).toBeGreaterThanOrEqual(o.x - 0.5);
  expect(i.x + i.width).toBeLessThanOrEqual(o.x + o.width + 0.5);
}

async function expectFits(page: Page): Promise<void> {
  const scroll = page.locator('.comments-view .list-scroll');
  const sizes = await scroll.evaluate((el) => ({ s: el.scrollWidth, c: el.clientWidth }));
  expect(sizes.s, `scrollWidth ${sizes.s} > clientWidth ${sizes.c}`).toBeLessThanOrEqual(
    sizes.c,
  );
  for (const row of await page.locator('.comments-row').all()) {
    await expectInside(row.locator('.comments-menu button'), scroll);
    await expectInside(
      row.locator('.comments-badge'),
      row.locator('td:has(.comments-badge)'),
    );
  }
}

async function expectDeleteMenu(page: Page): Promise<void> {
  await page.locator('.comments-row .comments-menu button').first().click();
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
  await page.keyboard.press('Escape');
}

for (const status of ['All', 'Resolved'] as const) {
  test.describe(`${status}`, () => {
    test.describe('887 px window (1591 × 1052)', () => {
      test.use({ viewport: { width: 1591, height: 1052 } });

      test('no horizontal bar, whole ⋯ and badge in the cell', async ({ page }) => {
        await openComments(page, status);
        await expectFits(page);
        await expectDeleteMenu(page);
        await expect(page.locator('.comments-col-count')).toBeVisible();
        await expect(page.locator('.comments-col-when')).toBeVisible();
      });
    });

    test.describe('narrow window (900 × 720)', () => {
      test.use({ viewport: { width: 900, height: 720 } });

      test('Msgs and When disappear, By becomes an avatar and the ⋯ stays whole', async ({
        page,
      }) => {
        await openComments(page, status);
        await expectFits(page);
        await expectDeleteMenu(page);
        await expect(page.locator('.comments-col-count')).toBeHidden();
        await expect(page.locator('.comments-col-when')).toBeHidden();
        await expect(page.locator('.comments-count').first()).toBeHidden();
        await expect(page.locator('.comments-when').first()).toBeHidden();
        await expect(page.locator('.comments-by-name').first()).toBeHidden();
        await expect(page.locator('.comments-avatar').first()).toBeVisible();
        for (const name of ['Anchor', 'Last message', 'Status']) {
          await expect(page.getByRole('columnheader', { name })).toBeVisible();
        }
        await expect(page.locator('.comments-row .comments-last').first()).toBeVisible();
        await expect(page.locator('.comments-row .comments-badge').first()).toBeVisible();
      });
    });
  });
}

test.describe('initial height of the bottom window (900 × 720, no saved height)', () => {
  test.use({ viewport: { width: 900, height: 720 } });

  test('Comments shows 4 whole rows, all with the height of one row', async ({
    page,
  }) => {
    await openComments(page, 'All', await exampleWithFourThreads());
    // The unread dot stays on the same line as the anchor: no row exceeds one line of text.
    const sizes = await page.locator('.comments-view .list-scroll').evaluate((el) => {
      const rows = [...el.querySelectorAll('.comments-row')];
      const heights = rows.map((r) => r.getBoundingClientRect().height);
      const box = el.getBoundingClientRect();
      const last = rows[rows.length - 1]!.getBoundingClientRect();
      return { client: el.clientHeight, heights, hidden: last.bottom - box.bottom };
    });
    expect(sizes.heights).toHaveLength(4);
    expect(new Set(sizes.heights).size, `row heights: ${sizes.heights.join(', ')}`).toBe(
      1,
    );
    expect(
      sizes.hidden,
      `.list-scroll clientHeight ${sizes.client}: the 4th row goes ${sizes.hidden} px past the edge`,
    ).toBeLessThanOrEqual(0);
  });
});

test.describe('bottom window tab strip (900 × 720)', () => {
  test.use({ viewport: { width: 900, height: 720 } });

  // Minimum slack (px) before the strip would scroll: the tabs' content against the header width
  // (with less room beside them, the header actions wrap to a second row and the tabs take the
  // whole line). It covers wider fonts on other machines and counts with more digits.
  const SLACK = 12;

  test('the six tabs fit whole, without scrolling and with slack', async ({ page }) => {
    await openComments(page, 'All');
    const strip = page.locator('.tool-window-bottom [role=tablist]');
    const sizes = await strip.evaluate((el) => ({
      s: el.scrollWidth,
      c: el.clientWidth,
      left: el.scrollLeft,
      content:
        (el.querySelector('[role=tab]:last-of-type')?.getBoundingClientRect().right ??
          0) - el.getBoundingClientRect().left,
      room: el.closest('.tool-window-head')!.getBoundingClientRect().width,
    }));
    expect(
      sizes.s,
      `tab strip: scrollWidth ${sizes.s} > clientWidth ${sizes.c} (scrollLeft ${sizes.left})`,
    ).toBeLessThanOrEqual(sizes.c);
    expect(
      sizes.room - sizes.content,
      `slack ${sizes.room - sizes.content} px < ${SLACK} px between the tabs (${sizes.content}) and the header width (${sizes.room})`,
    ).toBeGreaterThanOrEqual(SLACK);
  });
});

test.describe('anchor of the resolved conversation (900 × 720)', () => {
  test.use({ viewport: { width: 900, height: 720 } });

  for (const status of ['Resolved', 'All'] as const) {
    test(`${status}: the anchor button is struck through and gray`, async ({ page }) => {
      await openComments(page, status);
      const row = page.locator('.comments-row[data-resolved]').first();
      await expect(row).toBeVisible();
      const button = row.locator('.comments-anchor-button');
      const style = await button.evaluate((el) => {
        const muted = getComputedStyle(el.closest('.comments-row') as Element).color;
        const s = getComputedStyle(el);
        return { line: s.textDecorationLine, color: s.color, muted };
      });
      expect(style.line, `text-decoration-line: ${style.line}`).toContain('line-through');
      expect(style.line).not.toContain('underline');
      expect(style.color, `color ${style.color} != muted ${style.muted}`).toBe(
        style.muted,
      );
      await expect(button).toHaveAttribute('aria-label', /.+/);
    });
  }
});

// CL1 (stage #741, finding 4.12): with Details open at 900 × 720 the Status column and the
// search field are narrow; a cut text must end in an ellipsis (or be whole), never be chopped.
// The opening does not depend on the language (the other tests of this file are en-US).
for (const locale of ['en-US', 'pt-BR'] as const) {
  test.describe(`Comments with Details open (900 × 720, ${locale})`, () => {
    test.use({ viewport: { width: 900, height: 720 }, locale });

    test('status badges and the search placeholder are whole or end in an ellipsis', async ({
      page,
    }) => {
      await page.goto('/');
      await page
        .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
        .setInputFiles({
          name: 'full-example.zip',
          mimeType: 'application/zip',
          buffer: readFileSync(EXAMPLE_ZIP),
        });
      await expect(page.locator('.canvas-host')).toBeVisible();
      await page.getByText('Email', { exact: true }).first().click();
      await page.keyboard.press('Control+Shift+3');
      await expect(page.locator('.panel-details')).toBeVisible();
      await page.keyboard.press('Control+Shift+0');
      await page.locator('.comments-filters select').first().selectOption({ index: 0 });
      await expect(page.locator('.comments-row .comments-badge').first()).toBeVisible();
      const report = await page.evaluate(() => {
        const ellipsized = (el: Element | null) => {
          if (!el) return false;
          const s = getComputedStyle(el);
          return s.overflow === 'hidden' && s.textOverflow === 'ellipsis';
        };
        const badges = [
          ...document.querySelectorAll('.comments-row .comments-badge'),
        ].map((badge) => {
          const text = badge.querySelector('.comments-badge-text');
          return {
            text: (badge.textContent ?? '').trim(),
            ellipsis: ellipsized(text),
            cut: text ? text.scrollWidth > text.clientWidth : false,
          };
        });
        const search = document.querySelector<HTMLInputElement>(
          '.comments-filters input[type=search]',
        );
        return {
          badges,
          placeholder: search ? getComputedStyle(search).textOverflow : null,
        };
      });
      expect(report.badges.length).toBeGreaterThan(0);
      for (const badge of report.badges) {
        expect(badge.ellipsis, `badge "${badge.text}" has no ellipsis on its text`).toBe(
          true,
        );
      }
      expect(report.placeholder, 'the search placeholder has no ellipsis').toBe(
        'ellipsis',
      );
    });
  });
}
