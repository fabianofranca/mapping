import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';

// F1 of #4038: the Catalog Playground redraws when a field of a `provide`/`inherit` library
// changes (List item State), in a real Chromium.

const FIXTURE = join(process.cwd(), 'tests', 'fixtures', 'provide-inherit');

async function fixtureZip(): Promise<Buffer> {
  const zip = new JSZip();
  const walk = (path: string): void => {
    for (const entry of readdirSync(join(FIXTURE, path), { withFileTypes: true })) {
      const rel = path === '' ? entry.name : `${path}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else zip.file(rel, readFileSync(join(FIXTURE, rel)));
    }
  };
  walk('');
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function openLibrary(page: Page, buffer: Buffer): Promise<void> {
  await page.goto('/');
  await page.locator('input[data-library-zip]').setInputFiles({
    name: 'provide-inherit.zip',
    mimeType: 'application/zip',
    buffer,
  });
  await expect(page.getByRole('main', { name: 'Library catalog' })).toBeVisible();
}

/** The color of one pixel of the Playground image (at the image's logical coordinates). */
async function pixel(page: Page, x: number, y: number): Promise<string> {
  return page.locator('.catalog-playground-stage img.catalog-image').evaluate(
    async (img: HTMLImageElement, at) => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.drawImage(img, 0, 0);
      const ratio = img.naturalWidth / (parseFloat(img.style.width) || img.naturalWidth);
      const [r, g, b] = context.getImageData(at.x * ratio, at.y * ratio, 1, 1).data;
      return [r, g, b]
        .map((v) => (v ?? 0).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    },
    { x, y },
  );
}

const source = (page: Page): Promise<string | null> =>
  page.locator('.catalog-playground-stage img.catalog-image').getAttribute('src');

test('List item and Radio: the Playground redraws with each State', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openLibrary(page, await fixtureZip());
  await page.locator('button[data-type-id="list-item"]').click();
  const stage = page.getByRole('region', { name: 'Playground' });
  await expect(stage.locator('img.catalog-image')).toBeVisible();
  const states = page.locator('.catalog-playground-form .segmented');
  const enabled = await source(page);
  expect(await pixel(page, 60, 28)).toBe('2563EB');
  await states.getByRole('button', { name: 'disabled' }).click();
  await expect.poll(() => source(page)).not.toBe(enabled);
  expect(await pixel(page, 60, 28)).toBe('9CA3AF');
  expect(await pixel(page, 124, 28)).toBe('9CA3AF');
  await states.getByRole('button', { name: 'skeleton' }).click();
  await expect.poll(() => pixel(page, 60, 28)).toBe('E5E7EB');
  expect(await pixel(page, 124, 28)).toBe('E5E7EB');
  expect(await pixel(page, 92, 28)).toBe('2563EB');
});

test('Radio: the Playground redraws with each State', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openLibrary(page, await fixtureZip());
  await page.locator('button[data-type-id="radio"]').click();
  await expect(page.locator('.catalog-playground-stage img.catalog-image')).toBeVisible();
  const enabled = await source(page);
  expect(await pixel(page, 12, 12)).toBe('2563EB');
  await page
    .locator('.catalog-playground-form .segmented')
    .getByRole('button', { name: 'disabled' })
    .click();
  await expect.poll(() => source(page)).not.toBe(enabled);
  expect(await pixel(page, 12, 12)).toBe('9CA3AF');
});
