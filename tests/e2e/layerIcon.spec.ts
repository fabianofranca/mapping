import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { serialize } from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';
import { addAnnotationIn } from './freeLayerFixture';
import { addImage, canvasPoint, drawMarking, enterEdit, exportMapping } from './helpers';

// The layer icon in Details and "Icon…" on a free layer (stage #5127, LM3, decisions 24 and 25): the ⋮ picks an
// icon of a project pack, the header draws it in the layer color, "Color…" recolors it, Ctrl+Z brings the dot back,
// and the disk has `layers[].icon`.

const NOW = '2026-12-18T12:00:00.000Z';
const PACK = JSON.stringify({
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [24, 24],
  icons: {
    heart: {
      paths: [{ d: 'M12 21 3 12a5 5 0 0 1 9-4 5 5 0 0 1 9 4z', fill: '#FF0000' }],
    },
    star: { paths: [{ d: 'M12 2 15 9l7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z' }] },
  },
});

async function openProject(page: Page): Promise<void> {
  const p = {
    ...projectWithLayer({
      id: '00000000-0000-4000-8000-0000000005127',
      name: 'Layer icon',
      now: NOW,
      firstLayer: { id: 'L1', name: 'Layer 1', color: '#1e88e5' },
      firstPage: { id: 'PG1', name: 'Page 1' },
    }),
    iconPacks: [{ id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: null }],
  };
  const zip = new JSZip();
  const opts = { date: new Date(NOW), compression: 'DEFLATE' as const };
  zip.file('mapping.json', serialize(p), opts);
  zip.file('icons/brand.json', PACK, opts);
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'layer-icon.zip',
      mimeType: 'application/zip',
      buffer: await zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' }),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);
}

test('a free layer gets an icon from the ⋮; the header draws it in the layer color', async ({
  page,
}) => {
  await openProject(page);
  await addImage(page);
  await drawMarking(page, await canvasPoint(page));
  await addAnnotationIn(page);

  const card = page.locator('.layer-group[data-layer="L1"]');
  await expect(card.locator('.layer-dot')).toBeVisible();

  await card.getByRole('button', { name: /^More actions for layer/ }).click();
  await page.getByRole('menuitem', { name: 'Icon…' }).click();
  await expect(page.getByRole('group', { name: 'Pack: Brand' })).toBeVisible();
  await page.getByRole('option', { name: 'star' }).click();

  const icon = card.locator('svg.layer-icon');
  await expect(icon).toBeVisible();
  await expect(card.locator('.layer-dot')).toHaveCount(0);
  const color = (): Promise<string> => icon.evaluate((el) => getComputedStyle(el).color);
  expect(await color()).toBe('rgb(30, 136, 229)');

  await card.getByRole('button', { name: /^More actions for layer/ }).click();
  await page.getByRole('menuitem', { name: 'Color…' }).click();
  await page
    .getByRole('group', { name: /^Color of layer/ })
    .locator('button')
    .nth(2)
    .click();
  await expect.poll(color).not.toBe('rgb(30, 136, 229)');

  const saved = (await exportMapping(page)).mapping as unknown as {
    layers: { id: string; icon?: unknown }[];
  };
  expect(saved.layers.find((l) => l.id === 'L1')?.icon).toEqual({
    pack: 'brand',
    name: 'star',
  });

  // Undo: the recolor, then the icon (the dot comes back).
  await page.keyboard.press('Control+Z');
  await page.keyboard.press('Control+Z');
  await expect(card.locator('.layer-dot')).toBeVisible();
});
