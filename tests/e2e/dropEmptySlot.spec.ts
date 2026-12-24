// #5896, M1 (R29.11, R56.9): the Material 3 top app bar's `actions` slot hugs its children, so while it is
// empty it has no width. An Icon button dragged to the right end of the bar still goes into it.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { applyPackageZip, drag, enterEdit } from './helpers';

const FOLDER = 'drop-empty-slot';

interface Disk {
  markings: { id: string; parentId: string | null; slot?: string }[];
}

async function markings(page: Page): Promise<Disk['markings']> {
  const raw = await page.evaluate(async (folder) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(folder);
    const handle = await dir.getFileHandle('mapping.json');
    // A save that lands between getFile() and text() makes the read fail with NotReadableError.
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await (await handle.getFile()).text();
      } catch (error) {
        if (attempt === 20) throw error;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  }, FOLDER);
  return (JSON.parse(raw) as Disk).markings;
}

/** The selected marking's box, in page pixels. */
async function selectionBox(page: Page) {
  const host = page.locator('.canvas-host');
  await expect(host).toHaveAttribute('data-selection-box', /\d/);
  const raw = (await host.getAttribute('data-selection-box'))!;
  const [x, y, width, height] = raw.match(/-?[\d.]+/g)!.map(Number);
  const origin = (await host.boundingBox())!;
  return { x: origin.x + x!, y: origin.y + y!, width: width!, height: height! };
}

test('an Icon button dragged to the right end of a top app bar goes into actions', async ({
  page,
}) => {
  await page.addInitScript((name) => {
    Reflect.set(window, 'showDirectoryPicker', async () => {
      const root = await navigator.storage.getDirectory();
      return root.getDirectoryHandle(name, { create: true });
    });
  }, FOLDER);
  await page.goto('/');
  await page.getByRole('button', { name: /Open folder/ }).click();
  await page.getByRole('textbox').fill(FOLDER);
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);
  await page
    .locator('.main-bar')
    .getByRole('button', { name: 'Specializations', exact: true })
    .click();
  await applyPackageZip(
    page,
    'material3-compose.zip',
    readFileSync('examples/material3-compose.zip'),
  );
  await page.getByRole('button', { name: 'New container' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Screens');
  await dialog.getByLabel('Preset size').selectOption({ label: 'Custom' });
  await dialog.getByLabel('Width', { exact: true }).fill('412');
  await dialog.getByLabel('Height', { exact: true }).fill('300');
  await dialog.getByRole('button', { name: 'Create container' }).click();
  await expect(dialog).toBeHidden();

  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page
    .getByRole('button', { name: /^Add to container Screens: Top app bar$/ })
    .click();
  const bar = await selectionBox(page);
  await page
    .getByRole('button', { name: /^Add inside Top app bar.*: Icon button$/ })
    .click();
  await expect.poll(async () => (await markings(page)).length).toBe(2);
  const child = async () => (await markings(page)).find((m) => m.parentId !== null)!;
  expect((await child()).slot).toBe('navigationIcon');

  await expect.poll(async () => (await selectionBox(page)).width).toBeLessThan(bar.width);
  const icon = await selectionBox(page);
  const y = icon.y + icon.height / 2;
  await drag(
    page,
    { x: icon.x + icon.width / 2, y },
    { x: bar.x + bar.width - icon.width / 2, y },
  );
  await expect.poll(async () => (await child()).slot).toBe('actions');
});
