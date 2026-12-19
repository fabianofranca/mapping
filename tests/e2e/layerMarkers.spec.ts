import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import {
  addAnnotation,
  addContainer,
  addLayer,
  createMarking,
  serialize,
  setLayerIcon,
} from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';
import { enterEdit } from './helpers';
import { blocksPng } from './png';

// The layer marker's click and popover (stage #5127, LM6, decisions 33 and 34): click the pill's icon, read the popover
// beside the marking, click a row, read the item in Details; View has no add button, Edit has one.

const NOW = '2026-12-19T12:00:00.000Z';
const PACK = JSON.stringify({
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [24, 24],
  icons: { bolt: { paths: [{ d: 'M13 2 4 14h7l-1 8 9-12h-7z' }] } },
});

async function zip(): Promise<Buffer> {
  let p = projectWithLayer({
    id: '00000000-0000-4000-8000-0000000005128',
    name: 'Layer markers',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Layer 1', color: '#1e88e5' },
    firstPage: { id: 'PG1', name: 'Page 1' },
  });
  p = addContainer(p, { id: 'I1', file: 'images/g.png', width: 800, height: 600 });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    name: 'Strip',
    rect: { x: 100, y: 100, width: 500, height: 300 },
  });
  p = addLayer(p, { id: 'EV', name: 'Events', color: '#FB8C00' });
  p = addAnnotation(p, { id: 'E1', markingId: 'M1', layerId: 'EV', name: 'Click' });
  p = addAnnotation(p, { id: 'E2', markingId: 'M1', layerId: 'EV', name: 'Press' });
  p = {
    ...setLayerIcon(p, 'EV', { pack: 'brand', name: 'bolt' }),
    iconPacks: [{ id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: null }],
  } as typeof p;
  const z = new JSZip();
  const opts = { date: new Date(NOW), compression: 'DEFLATE' as const };
  z.file('mapping.json', serialize(p), opts);
  z.file('icons/brand.json', PACK, opts);
  z.file('images/g.png', blocksPng(800, 600, [240, 240, 240], []), opts);
  return z.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({ name: 'p.zip', mimeType: 'application/zip', buffer: await zip() });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await expect(page.locator('.canvas-host')).toHaveAttribute('data-layer-markers', '1');
}

/** A point on the first icon of the marking's pill, in page px (`data-layer-marker-boxes`: host-relative CSS px). */
async function pillPoint(page: Page): Promise<{ x: number; y: number }> {
  const host = page.locator('.canvas-host');
  const raw = (await host.getAttribute('data-layer-marker-boxes')) ?? '';
  const [, , x, y, width, height] = raw.split(';')[0]!.split(' ');
  const box = (await host.boundingBox())!;
  return {
    x: box.x + Number(x) + Math.min(14, Number(width) / 2),
    y: box.y + Number(y) + Number(height) / 2,
  };
}

test('a click on the pill opens the popover beside the marking; a row opens the item in Details', async ({
  page,
}) => {
  await open(page);
  const point = await pillPoint(page);
  await page.mouse.click(point.x, point.y);

  const popover = page.getByRole('dialog', {
    name: 'Items of the layers on this marking',
  });
  await expect(popover).toBeVisible();
  await expect(popover.getByText('Events', { exact: true })).toBeVisible();
  await expect(popover.getByText('2 on this marking')).toBeVisible();
  await expect(popover.getByRole('button', { name: 'Click' })).toBeVisible();
  // Beside the marking, never over it: the popover does not cover the pill that opened it.
  const box = (await popover.boundingBox())!;
  expect(point.x < box.x || point.x > box.x + box.width).toBe(true);

  await popover.getByRole('button', { name: 'Press' }).click();
  await expect(popover).toBeHidden();
  await expect(page.locator('[data-annotation="E2"]')).toBeVisible();
});

test('View has no add button; Edit has one that starts the add flow', async ({
  page,
}) => {
  await open(page);
  const point = await pillPoint(page);
  await page.mouse.click(point.x, point.y);
  const popover = page.getByRole('dialog', {
    name: 'Items of the layers on this marking',
  });
  await expect(popover).toBeVisible();
  await expect(popover.getByRole('button', { name: /^Add to/ })).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();

  await enterEdit(page);
  await page.mouse.click(point.x, point.y);
  await popover.getByRole('button', { name: 'Add to Events…' }).click();
  await expect(popover).toBeHidden();
  await expect(page.locator('[data-annotation]')).toHaveCount(3);
});
