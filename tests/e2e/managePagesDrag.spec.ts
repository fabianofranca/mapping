import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { createPage, serialize } from '../../src/model';
import { fixtureFiles, fixtureProject } from './proposalFixture';

// Stage #4341 (PN2): Manage pages reorders by dragging the grip; the body scrolls by itself near
// its edge; Esc cancels the drag without closing the dialog; Ctrl+Z restores in one step.

test.use({ viewport: { width: 900, height: 720 } });

const PAGES = 30;
const num = (n: number) => String(n).padStart(2, '0');

async function zipWithManyPages(): Promise<Buffer> {
  const files = fixtureFiles();
  let project = fixtureProject();
  for (let i = 1; i <= PAGES; i++) {
    project = createPage(project, { id: `PGX${i}`, name: `Page ${num(i)}` });
  }
  files.set('mapping.json', serialize(project));
  const zip = new JSZip();
  for (const [path, content] of files) zip.file(path, content);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function openManagePages(page: Page) {
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'store.zip',
      mimeType: 'application/zip',
      buffer: await zipWithManyPages(),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.getByRole('button', { name: /^Page:/ }).click();
  await page.getByRole('button', { name: 'Manage pages…' }).click();
  await expect(page.getByRole('dialog', { name: 'Manage pages' })).toBeVisible();
}

const tableNames = (page: Page) =>
  page.locator('.page-table tbody th.page-name').evaluateAll((els) =>
    els.map((el) => {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.page-open-mark, button').forEach((n) => n.remove());
      return clone.textContent?.trim() ?? '';
    }),
  );

test('drags a page past the visible end, the body scrolls by itself, Ctrl+Z restores', async ({
  page,
}) => {
  await openManagePages(page);
  const before = await tableNames(page);
  const moved = before[2] ?? '';
  const body = page.locator('[data-dialog-body]');
  const grip = page.getByRole('button', { name: `Move ${moved}`, exact: true });
  const box = (await grip.boundingBox())!;
  const bodyBox = (await body.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, bodyBox.y + bodyBox.height - 4, {
    steps: 5,
  });
  await expect
    .poll(() => body.evaluate((el) => el.scrollTop), { timeout: 10_000 })
    .toBeGreaterThan(0);
  await expect
    .poll(
      () => body.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 2),
      { timeout: 15_000 },
    )
    .toBe(true);
  const lastRow = page.locator('.page-table tbody tr').last();
  const lastBox = (await lastRow.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, lastBox.y + lastBox.height - 2, {
    steps: 5,
  });
  await page.mouse.up();

  const after = await tableNames(page);
  expect(after.at(-1)).toBe(moved);
  expect(after).toEqual([...before.filter((n) => n !== moved), moved]);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: /^Page:/ }).click();
  const options = await page
    .getByRole('listbox', { name: 'Pages' })
    .getByRole('option')
    .allInnerTexts();
  expect(options.at(-1)).toContain(moved);
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+z');
  await page.getByRole('button', { name: /^Page:/ }).click();
  await page.getByRole('button', { name: 'Manage pages…' }).click();
  expect(await tableNames(page)).toEqual(before);
});

test('Esc during a drag changes nothing and the dialog stays open', async ({ page }) => {
  await openManagePages(page);
  const before = await tableNames(page);
  const grip = page.getByRole('button', { name: `Move ${before[1]}`, exact: true });
  const box = (await grip.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 70, { steps: 4 });
  await expect(page.locator('.page-table tr[data-drop]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.page-table tr[data-drop]')).toHaveCount(0);
  await page.mouse.up();
  await expect(page.getByRole('dialog', { name: 'Manage pages' })).toBeVisible();
  expect(await tableNames(page)).toEqual(before);
});
