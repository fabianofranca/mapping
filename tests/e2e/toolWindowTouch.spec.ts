import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { addContainer, createMarking, serialize } from '../../src/model';
import { blocksPng } from './png';
import { projectWithLayer } from '../support/projectWithLayer';
import { Fingers } from './touch';

// Stage #4733, T5 (decision 17): with a finger, the tool window dividers resize the windows. Without
// `touch-action: none` the browser takes the touch for a pan and cancels the pointer.

test.use({ hasTouch: true });

const NOW = '2026-11-18T12:00:00.000Z';

async function zip(): Promise<Buffer> {
  let p = projectWithLayer({
    name: 'Touch windows',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Components', color: '#1e88e5' },
  });
  p = addContainer(p, { id: 'I1', file: 'images/g.png', width: 800, height: 600 });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    name: 'Strip',
    rect: { x: 10, y: 10, width: 300, height: 80 },
  });
  const z = new JSZip();
  const opts = { date: new Date(NOW), compression: 'DEFLATE' as const };
  z.file('mapping.json', serialize(p), opts);
  z.file('images/g.png', blocksPng(800, 600, [240, 240, 240], []), opts);
  return z.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({ name: 'p.zip', mimeType: 'application/zip', buffer: await zip() });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  const details = page.locator('[data-strip-window="details"]');
  if ((await details.getAttribute('aria-pressed')) !== 'true') await details.click();
  await page.locator('[data-strip-window="conversation"]').click();
}

async function center(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('a finger drag on a side divider resizes the window', async ({ page }) => {
  await open(page);
  const fingers = await Fingers.attach(page);
  const win = page.locator('.tool-window-right').first();
  const before = (await win.boundingBox())!.width;
  const at = await center(page, '.tool-window-right .tool-resizer');
  // The right window grows when the divider moves left.
  await fingers.drag(at, { x: at.x - 60, y: at.y });
  await expect
    .poll(async () => (await win.boundingBox())!.width)
    .toBeGreaterThan(before + 30);
});

test('a finger drag on the Details/Conversation splitter changes the Conversation height', async ({
  page,
}) => {
  await open(page);
  const fingers = await Fingers.attach(page);
  const conversation = page.locator('[data-window="conversation"]');
  const before = (await conversation.boundingBox())!.height;
  const at = await center(page, '.tool-splitter');
  await fingers.drag(at, { x: at.x, y: at.y - 50 });
  await expect
    .poll(async () => (await conversation.boundingBox())!.height)
    .toBeGreaterThan(before + 25);
});
