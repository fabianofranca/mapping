import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { drawnExportZip } from './drawnExportFixture';

// Stage #4056, DI3: "Export image…" draws. A container without a file that holds a component exports a PNG of the
// container's size with the component drawn; a plain canvas marking cannot be exported. `showSaveFilePicker` is removed
// so the download path runs.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });
});

async function importProject(page: Page): Promise<void> {
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'screens.zip',
      mimeType: 'application/zip',
      buffer: await drawnExportZip(),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await expect(page.locator('.canvas-host')).toHaveAttribute('data-components', '1');
}

async function openItemMenu(page: Page, name: string) {
  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  return page.getByRole('menu');
}

/** Decodes the PNG in the page: its size, and the RGBA of a pixel. */
async function decode(page: Page, png: Buffer, x: number, y: number) {
  return page.evaluate(
    async ({ data, px, py }) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no 2d context');
      context.drawImage(bitmap, 0, 0);
      return {
        width: bitmap.width,
        height: bitmap.height,
        pixel: Array.from(context.getImageData(px, py, 1, 1).data),
      };
    },
    { data: png.toString('base64'), px: x, py: y },
  );
}

test('exports a container without a file with its component drawn', async ({ page }) => {
  await importProject(page);
  const menu = await openItemMenu(page, 'Screen');
  const item = menu.getByRole('menuitem', { name: 'Export image…' });
  await expect(item).toBeEnabled();
  const download = page.waitForEvent('download');
  await item.click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Screen.png');
  const png = await readFile(await file.path());
  // The container is 360 × 800; the button is centered at (180, 100); (2, 2) is the background.
  const inside = await decode(page, png, 180, 100);
  expect(inside.width).toBe(360);
  expect(inside.height).toBe(800);
  const background = await decode(page, png, 2, 2);
  expect(background.pixel).toEqual([255, 255, 255, 255]);
  expect(inside.pixel).not.toEqual(background.pixel);
});

test('"Export image…" is disabled on a plain canvas marking', async ({ page }) => {
  await importProject(page);
  const menu = await openItemMenu(page, 'Solta');
  const item = menu.getByRole('menuitem', { name: 'Export image…' });
  await expect(item).toBeDisabled();
  await expect(item).toHaveAttribute(
    'title',
    'Only components can be exported from the canvas. Notes are not exported.',
  );
});
