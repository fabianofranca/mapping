import { expect, test, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  createProject,
  drawMarking,
  enterEdit,
  exportMapping,
  projectAction,
  type MappingJson,
  type Rect,
} from './helpers';

// Mirror containers (stage #5513 MI6, decisions 12 and 13): "Create mirror" from the container's
// menu, the mirrored content on the canvas, and a marking of the mirror's own.

const PACKAGE_DIR = 'tests/fixtures/material3';
/** Margin, in screen px, that the fit leaves around everything (`FIT_PADDING`). */
const FIT_PADDING = 24;

/** Zip of the Material 3 package, generated on the fly from the repository folder. */
async function packageZip(): Promise<Buffer> {
  const zip = new JSZip();
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else zip.file(relative(PACKAGE_DIR, path), readFileSync(path));
    }
  };
  walk(PACKAGE_DIR);
  return zip.generateAsync({ type: 'nodebuffer' });
}

/** A container "Home" (360 × 800) with a Material 3 button placed from the Palette. */
async function screenWithButton(page: Page, host: Locator): Promise<void> {
  await createProject(page, 'Mirrors');
  await enterEdit(page);
  await page.getByRole('button', { name: 'New container' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Home');
  await dialog.getByRole('button', { name: 'Create container' }).click();
  await expect(host).toHaveAttribute('data-images', '1');
  await projectAction(page, 'Specializations');
  await page.locator('input[type=file][accept=".zip,application/zip"]').setInputFiles({
    name: 'material3.zip',
    mimeType: 'application/zip',
    buffer: await packageZip(),
  });
  const confirm = page.getByRole('button', { name: 'Apply', exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'applied' })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page.getByRole('button', { name: /^Add.*: Button$/ }).click();
  await expect(host).toHaveAttribute('data-components', /^[1-9]/);
}

async function fitAll(page: Page, host: Locator): Promise<void> {
  const before = Number((await host.getAttribute('data-fits')) ?? 0);
  await page.getByRole('button', { name: 'Fit all' }).click();
  await expect(host).toHaveAttribute('data-fits', String(before + 1));
}

/** Where a rectangle of a container (its own pixels) is on screen right after Fit all. */
async function onScreen(
  host: Locator,
  mapping: MappingJson,
  containerId: string,
  rect: Rect,
): Promise<Rect> {
  const box = await host.boundingBox();
  if (!box) throw new Error('canvas has no size');
  const rects = mapping.containers.map((c) => ({
    x: c.placement.x,
    y: c.placement.y,
    right: c.placement.x + c.width * c.placement.scale,
    bottom: c.placement.y + c.height * c.placement.scale,
  }));
  const x0 = Math.min(...rects.map((c) => c.x));
  const y0 = Math.min(...rects.map((c) => c.y));
  const x1 = Math.max(...rects.map((c) => c.right));
  const y1 = Math.max(...rects.map((c) => c.bottom));
  const scale = Math.min(
    (box.width - 2 * FIT_PADDING) / (x1 - x0),
    (box.height - 2 * FIT_PADDING) / (y1 - y0),
  );
  const container = mapping.containers.find((c) => c.id === containerId);
  if (!container) throw new Error(containerId);
  const { x, y, scale: own } = container.placement;
  return {
    x: box.x + box.width / 2 + (x + rect.x * own - (x0 + x1) / 2) * scale,
    y: box.y + box.height / 2 + (y + rect.y * own - (y0 + y1) / 2) * scale,
    width: rect.width * own * scale,
    height: rect.height * own * scale,
  };
}

const center = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

test('a mirror is born beside the original, is selected by its content, takes its own markings and follows the original', async ({
  page,
}) => {
  const host = page.locator('.canvas-host');
  await screenWithButton(page, host);

  // "Create mirror" from the container's row menu.
  const tree = page.getByRole('button', { name: 'Marking tree', exact: true });
  if ((await page.locator('.tree-row').count()) === 0) await tree.click();
  await page.getByRole('button', { name: 'Actions for Home' }).click();
  await page.getByRole('menuitem', { name: 'Create mirror' }).click();
  await expect(host).toHaveAttribute('data-images', '2');
  const details = page.getByRole('region', { name: 'Mirror' });
  await expect(details).toContainText('Mirror of: Home');

  await fitAll(page, host);
  const { mapping } = await exportMapping(page);
  const [original, mirror] = mapping.containers;
  if (!original || !mirror) throw new Error('two containers expected');
  expect(mirror).toMatchObject({ mirrorOf: original.id, file: null });
  expect(mirror.placement.y).toBe(original.placement.y);
  expect(mirror.placement.x).toBeGreaterThan(
    original.placement.x + original.width * original.placement.scale,
  );
  const button = mapping.markings.find((m) => m.containerId === original.id);
  if (!button) throw new Error('the button marking');

  // A tap on the mirrored button selects the mirror, not the original's marking.
  const onOriginal = center(await onScreen(host, mapping, original.id, button.rect));
  const mirrored = await onScreen(host, mapping, mirror.id, button.rect);
  await page.mouse.click(onOriginal.x, onOriginal.y);
  await expect(details).toBeHidden();
  await page.mouse.click(center(mirrored).x, center(mirrored).y);
  await expect(details).toContainText('Mirror of: Home');

  // Renaming the button's text on the original changes what the mirror draws.
  await page.mouse.click(onOriginal.x, onOriginal.y);
  const label = page.getByRole('textbox', { name: 'Label', exact: true });
  await expect(label).toBeVisible();
  const before = await page.screenshot({ clip: mirrored });
  await label.fill('Delete everything now');
  await label.press('Enter');
  await expect
    .poll(async () => (await page.screenshot({ clip: mirrored })).equals(before))
    .toBe(false);

  // A rectangle drawn over the mirrored screen is the mirror's own marking.
  const spot = await onScreen(host, mapping, mirror.id, {
    x: 80,
    y: 500,
    width: 200,
    height: 150,
  });
  await drawMarking(page, center(spot), { width: spot.width, height: spot.height });
  const after = (await exportMapping(page)).mapping;
  expect(after.markings.filter((m) => m.containerId === mirror.id)).toHaveLength(1);
  expect(after.markings.filter((m) => m.containerId === original.id)).toHaveLength(1);
});
