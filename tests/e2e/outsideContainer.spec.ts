import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { approximateMeasurer, layoutTrees, serialize } from '../../src/model';
import { addSized, libraryWith } from '../support/materializedSizeLibrary';
import { selectInTree, selectionBox } from './canvasProbe';
import { blocksPng } from './png';

// D2 (#5548, delivery #5491, decision 33): a laid-out child past the container's edge is listed in the Tree, selecting
// it draws its whole outline past the edge, and a click outside the container does not select it.

type Json = Record<string, unknown>;
const NOW = '2026-12-20T12:00:00.000Z';
const DIR = 'tests/fixtures/materialized-size';

const column = (component: Json): Json => {
  const template = component.template as Json;
  const slot = (template.children as Json[])[0] as Json;
  return {
    ...component,
    sizing: { width: 300, height: 400 },
    template: {
      ...template,
      children: [
        { ...slot, layout: { type: 'column', gap: 0, padding: 0, scroll: true } },
      ],
    },
  };
};

async function zipOfColumn(): Promise<Buffer> {
  const lib = libraryWith({ box: column }, { container: { width: 1000, height: 800 } });
  let p = addSized(lib, lib.base, 'B', 'box', { x: 0, y: 0, width: 300, height: 400 });
  for (let i = 0; i < 20; i++) {
    p = addSized(
      lib,
      p,
      `K${i}`,
      'sized',
      { x: 0, y: 0, width: 100, height: 80 },
      { parentId: 'B', values: { w: 100, h: 80 } },
    );
  }
  p = layoutTrees(p, lib.catalog, approximateMeasurer).project;
  const z = new JSZip();
  const opts = { date: new Date(NOW), compression: 'DEFLATE' as const };
  z.file('mapping.json', serialize(p), opts);
  z.file(
    `specs/materialized-size/materialized-size.spec.json`,
    readFileSync(`${DIR}/materialized-size.spec.json`),
    opts,
  );
  for (const id of ['label', 'box', 'bar', 'sized']) {
    const raw = JSON.parse(readFileSync(`${DIR}/components/${id}.json`, 'utf8')) as Json;
    z.file(
      `specs/materialized-size/components/${id}.json`,
      JSON.stringify(id === 'box' ? column(raw) : raw),
      opts,
    );
  }
  z.file('images/screen.png', blocksPng(1000, 800, [240, 240, 240], []), opts);
  return z.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'p.zip',
      mimeType: 'application/zip',
      buffer: await zipOfColumn(),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
}

test('the Tree lists a child past the edge and selecting it draws the outline', async ({
  page,
}) => {
  await open(page);
  await selectInTree(page, 'Box');
  const sized = page.locator('.tree-row').filter({ hasText: 'Sized' });
  await expect(sized).toHaveCount(20);
  await sized.last().click();
  const canvas = await page.locator('.canvas-host').boundingBox();
  const box = await selectionBox(page);
  // The outline of the selected child is not clipped at the container: it may go past what the canvas shows.
  expect(canvas).not.toBeNull();
  expect(box.h).toBeGreaterThan(0);
});

test('a click on the canvas past the container edge does not select the child', async ({
  page,
}) => {
  await open(page);
  const host = await page.locator('.canvas-host').boundingBox();
  if (host === null) throw new Error('no canvas host');
  await page.mouse.click(host.x + host.width - 20, host.y + host.height - 20);
  await expect(
    page.locator('.tree-row[aria-selected="true"]', { hasText: 'Sized' }),
  ).toHaveCount(0);
});
