import JSZip from 'jszip';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { catalogPageFiles } from '../support/catalogPageFixture';
import { createProject, enterEdit, projectAction, applyPackageZip } from './helpers';

// Catalog component page (#4351, CP4): the dialog maximizes inside the window, the index jumps to
// the sections and the wheel scrolls the dialog body from anywhere in the dialog.

const SIZES = [
  { width: 1280, height: 720 },
  { width: 900, height: 720 },
];

async function fixtureZip(extraCardText = ''): Promise<Buffer> {
  const zip = new JSZip();
  for (const file of catalogPageFiles())
    zip.file(
      file.path,
      file.path === 'docs/card.md'
        ? (file.text ?? '') + extraCardText
        : (file.text ?? ''),
    );
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function openCardPage(page: Page, extraCardText = ''): Promise<Locator> {
  await page.goto('/');
  await createProject(page, 'Page');
  await enterEdit(page);
  await projectAction(page, 'Specializations');
  await applyPackageZip(page, 'catalog-page.zip', await fixtureZip(extraCardText));
  await page.keyboard.press('Control+Shift+9');
  await page
    .locator('.catalog-window select')
    .selectOption({ label: 'Test catalog page' });
  await page.locator('.catalog-window button[data-type-id="card"]').first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Opens the card page and maximizes it: the index of sections only shows maximized. */
async function openMaximizedCardPage(page: Page): Promise<Locator> {
  const dialog = await openCardPage(page);
  await dialog.getByRole('button', { name: 'Maximize' }).click();
  await expect(dialog).toHaveClass(/dialog-max/);
  return dialog;
}

/** The `--space-4` token in pixels, resolved through a probe element. */
const space4 = async (page: Page): Promise<number> =>
  page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.width = 'var(--space-4)';
    probe.style.position = 'absolute';
    document.body.append(probe);
    const width = probe.getBoundingClientRect().width;
    probe.remove();
    return width;
  });

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('no bounding box');
  return b;
}

// Pending defect of CP5: the sticky notice sat on top of the sticky index when the maximized
// dialog scrolled with a notice shown.
test.describe('notice and index in the maximized dialog', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  for (const scheme of ['light', 'dark'] as const) {
    test(`the index stays below the notice when scrolled (${scheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      const dialog = await openCardPage(
        page,
        '\n\n[Missing target](mapping://catalog-page/does-not-exist)\n',
      );
      await dialog.getByRole('button', { name: 'Maximize' }).click();
      await expect(dialog).toHaveClass(/dialog-max/);
      await dialog.getByRole('link', { name: 'Missing target' }).click();
      const notice = dialog.locator('.catalog-notice');
      await expect(notice).toBeVisible();
      await dialog.locator('.dialog-body').evaluate((el) => {
        el.scrollTop = 40;
      });
      const first = dialog
        .getByRole('navigation', { name: 'On this page' })
        .getByRole('button')
        .first();
      await expect
        .poll(async () => {
          const n = await box(notice);
          const f = await box(first);
          return f.y >= n.y + n.height - 1 || f.y + f.height <= n.y + 1;
        })
        .toBe(true);
    });
  }
});

for (const size of SIZES) {
  test.describe(`catalog page at ${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test('maximized dialog fits the window with the --space-4 margin', async ({
      page,
    }) => {
      const dialog = await openCardPage(page);
      await expect(dialog).toHaveClass(/dialog-lg/);
      await dialog.getByRole('button', { name: 'Maximize' }).click();
      await expect(dialog).toHaveClass(/dialog-max/);
      const restore = dialog.getByRole('button', { name: 'Restore size' });
      await expect(restore).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Maximize' })).toHaveCount(0);
      const margin = await space4(page);
      expect(margin).toBeGreaterThan(0);
      const b = await box(dialog);
      const tolerance = 1;
      expect(b.x).toBeGreaterThanOrEqual(margin - tolerance);
      expect(b.y).toBeGreaterThanOrEqual(margin - tolerance);
      expect(b.x + b.width).toBeLessThanOrEqual(size.width - margin + tolerance);
      expect(b.y + b.height).toBeLessThanOrEqual(size.height - margin + tolerance);
      expect(Math.abs(b.width - (size.width - 2 * margin))).toBeLessThanOrEqual(
        tolerance,
      );
      await restore.click();
      await expect(dialog).toHaveClass(/dialog-lg/);
      await expect(dialog.getByRole('button', { name: 'Maximize' })).toBeVisible();
    });

    test('the index lists the sections in order', async ({ page }) => {
      const dialog = await openMaximizedCardPage(page);
      const index = dialog.getByRole('navigation', { name: 'On this page' });
      await expect(index).toBeVisible();
      await expect(index.getByRole('button')).toHaveText([
        'Gallery',
        'Document',
        'Usage guide',
        'Properties',
        'Playground',
      ]);
    });

    test('an index click brings the Playground heading into view and focuses it', async ({
      page,
    }) => {
      const dialog = await openMaximizedCardPage(page);
      const body = dialog.locator('.dialog-body');
      await dialog
        .getByRole('navigation', { name: 'On this page' })
        .getByRole('button', { name: 'Playground' })
        .click();
      const heading = dialog.getByRole('heading', { name: 'Playground' });
      await expect(heading).toBeFocused();
      await expect
        .poll(async () => {
          const h = await box(heading);
          const bb = await box(body);
          return h.y >= bb.y - 1 && h.y + h.height <= bb.y + bb.height + 1;
        })
        .toBe(true);
    });

    test('the wheel over the index and over the page scrolls the dialog body', async ({
      page,
    }) => {
      const dialog = await openMaximizedCardPage(page);
      const body = dialog.locator('.dialog-body');
      const overflows = await body.evaluate((el) => el.scrollHeight > el.clientHeight);
      expect(overflows, 'the page body must overflow').toBe(true);
      const scrollTop = () => body.evaluate((el) => el.scrollTop);

      await dialog.getByRole('navigation', { name: 'On this page' }).hover();
      await page.mouse.wheel(0, 300);
      await expect.poll(scrollTop, { timeout: 5000 }).toBeGreaterThan(0);

      // The overflow is short: back to the top so the second wheel has room to scroll.
      await body.evaluate((el) => {
        el.scrollTop = 0;
      });
      await expect.poll(scrollTop).toBe(0);
      await dialog.getByRole('heading', { name: 'Document' }).hover();
      await page.mouse.wheel(0, 300);
      await expect.poll(scrollTop, { timeout: 5000 }).toBeGreaterThan(0);
    });

    test('Esc closes the dialog and the next opening is 820 px wide', async ({
      page,
    }) => {
      const dialog = await openCardPage(page);
      await dialog.getByRole('button', { name: 'Maximize' }).click();
      await expect(dialog).toHaveClass(/dialog-max/);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.locator('.catalog-window button[data-type-id="card"]').first().click();
      const reopened = page.getByRole('dialog');
      await expect(reopened).toBeVisible();
      await expect(reopened).toHaveClass(/dialog-lg/);
      await expect(reopened).not.toHaveClass(/dialog-max/);
      expect(Math.round((await box(reopened)).width)).toBe(820);
    });
  });
}
