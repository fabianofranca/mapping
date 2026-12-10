import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createProject, enterEdit, projectAction } from './helpers';

// T4 (stage #4733, decisions 7 and 16): the Palette drag with a finger. A horizontal swipe on a type row
// picks the component up and drops it where it is released; a vertical swipe scrolls the list; a second
// finger cancels. The touch is driven through CDP (`Input.dispatchTouchEvent`) in a `hasTouch` context.

test.use({ hasTouch: true });

const PACKAGE_DIR = 'tests/fixtures/material3';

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

interface Pt {
  readonly x: number;
  readonly y: number;
}

/** A finger through CDP: `down`, `move` in steps, `up` (lifts all); a second one can be added by id. */
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const points = new Map<number, Pt>();
  const send = (type: 'touchStart' | 'touchMove') =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [...points].map(([id, p]) => ({ id, x: p.x, y: p.y })),
    });
  return {
    async down(id: number, at: Pt) {
      points.set(id, at);
      await send('touchStart');
    },
    async move(id: number, to: Pt, steps = 6) {
      const from = points.get(id);
      if (!from) throw new Error(`finger ${id} is not down`);
      for (let i = 1; i <= steps; i += 1) {
        points.set(id, {
          x: from.x + ((to.x - from.x) * i) / steps,
          y: from.y + ((to.y - from.y) * i) / steps,
        });
        await send('touchMove');
      }
    },
    /** Lifts every finger (CDP's `touchEnd` takes no points). */
    async up() {
      points.clear();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    async end() {
      await cdp.detach();
    },
  };
}

async function setup(page: Page) {
  await createProject(page, 'Touch');
  await enterEdit(page);
  const host = page.locator('.canvas-host');
  await page.getByRole('button', { name: 'New container' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Home');
  await dialog.getByRole('button', { name: 'Create container' }).click();
  await expect(dialog).toBeHidden();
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
  const item = page.locator('li.library-type').filter({
    has: page.getByRole('button', { name: /^Add.*: Button$/ }),
  });
  await page.getByRole('button', { name: 'Fit all' }).click();
  const canvas = page.getByRole('main', { name: 'Project canvas' });
  const box = await canvas.boundingBox();
  const row = await item.boundingBox();
  if (!box || !row) throw new Error('no layout');
  return {
    host,
    item,
    box,
    row,
    center: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  };
}

test('a horizontal finger drag from the Palette to the canvas creates the instance there', async ({
  page,
}) => {
  const s = await setup(page);
  const finger = await fingers(page);
  const start = { x: s.row.x + 20, y: s.row.y + s.row.height / 2 };
  await finger.down(1, start);
  await finger.move(1, { x: start.x + 40, y: start.y }, 4);
  await expect(page.locator('.palette-drag-ghost')).toHaveCount(1);
  await finger.move(1, s.center, 10);
  await finger.up();
  await finger.end();
  await expect(s.host).toHaveAttribute('data-components', /^[1-9]/);
  await expect(page.locator('.palette-drag-ghost')).toHaveCount(0);
});

test('a vertical finger swipe on the Palette creates nothing and starts no drag', async ({
  page,
}) => {
  const s = await setup(page);
  const finger = await fingers(page);
  const start = { x: s.row.x + 20, y: s.row.y + s.row.height / 2 };
  await finger.down(1, start);
  await finger.move(1, { x: start.x + 2, y: start.y - 60 }, 8);
  await expect(page.locator('.palette-drag-ghost')).toHaveCount(0);
  await finger.up();
  await finger.end();
  await expect(s.host).toHaveAttribute('data-components', '0');
  await expect(page.locator('.palette-drag-ghost')).toHaveCount(0);
});

test('a second finger cancels the drag with nothing written', async ({ page }) => {
  const s = await setup(page);
  const finger = await fingers(page);
  const start = { x: s.row.x + 20, y: s.row.y + s.row.height / 2 };
  await finger.down(1, start);
  await finger.move(1, { x: start.x + 40, y: start.y }, 4);
  await expect(page.locator('.palette-drag-ghost')).toHaveCount(1);
  await finger.down(2, { x: s.center.x + 60, y: s.center.y + 60 });
  await expect(page.locator('.palette-drag-ghost')).toHaveCount(0);
  await finger.move(1, s.center, 6);
  await finger.up();
  await finger.end();
  await expect(s.host).toHaveAttribute('data-components', '0');
});
