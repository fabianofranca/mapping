import { expect, test } from '@playwright/test';
import {
  addImage,
  canvasPoint,
  createProject,
  drawMarking,
  enterEdit,
  openMarkingSection,
} from './helpers';

const viewportOf = async (page: import('@playwright/test').Page) =>
  page.locator('.canvas-host').getAttribute('data-viewport');

/** The view after it stops changing (the fit animates): three equal readings in a row. */
async function settledViewport(
  page: import('@playwright/test').Page,
): Promise<string | null> {
  let last: string | null = null;
  let same = 0;
  await expect
    .poll(
      async () => {
        const now = await viewportOf(page);
        same = now === last ? same + 1 : 0;
        last = now;
        return same;
      },
      { intervals: [100], timeout: 10_000 },
    )
    .toBeGreaterThanOrEqual(3);
  return last;
}

// Fit selection (EQ2): the button and `Shift+2` zoom and center the view on the
// selected items; with no selection they do nothing and, with focus in a field, the shortcut belongs to the field.

const numbers = (text: string | null): number[] => (text ?? '').split(' ').map(Number);

test('Fit selection: button, shortcut, no selection and with focus in a field', async ({
  page,
}) => {
  await createProject(page, 'Fit');
  await enterEdit(page);
  await addImage(page);
  const host = page.locator('.canvas-host');
  const fit = page.getByRole('button', { name: 'Fit selection' });

  // No selection (the newly added image comes selected): disabled button and shortcut without effect.
  await page.keyboard.press('Escape');
  await expect(fit).toBeDisabled();
  const viewport = async () => host.getAttribute('data-viewport');
  const initial = await viewport();
  await page.keyboard.press('Shift+2');
  expect(await viewport()).toBe(initial);

  // A small marking off center, then selected.
  const spot = await canvasPoint(page, 0.2);
  await drawMarking(page, { x: spot.x - 40, y: spot.y }, { width: 60, height: 40 });
  await page.mouse.click(spot.x - 40, spot.y);
  await expect(fit).toBeEnabled();
  const before = numbers(await viewport());

  await fit.click();
  await expect
    .poll(async () => numbers(await viewport())[2])
    .toBeGreaterThan(before[2] ?? 0);
  const centered = async () => {
    const [x = 0, y = 0, w = 0, h = 0] = numbers(
      await host.getAttribute('data-selection-box'),
    );
    const box = await host.boundingBox();
    if (!box) throw new Error('canvas has no size');
    // The framed box leaves the minimap strip free (fix CL1, 1.4): its height token and two `space-2`.
    const reserve = await page.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      const px = (name: string) => Number.parseFloat(css.getPropertyValue(name));
      return px('--size-minimap-height') + 2 * px('--space-2');
    });
    return {
      dx: x + w / 2 - box.width / 2,
      dy: y + h / 2 - (box.height - reserve) / 2,
      fits: x >= 0 && y >= 0 && x + w <= box.width && y + h <= box.height,
    };
  };
  const afterButton = await centered();
  expect(Math.abs(afterButton.dx)).toBeLessThan(1);
  expect(Math.abs(afterButton.dy)).toBeLessThan(1);
  expect(afterButton.fits).toBe(true);

  // The shortcut: after zooming out, Shift+2 fits again.
  const fitted = numbers(await viewport())[2] ?? 0;
  await page.keyboard.press('Control+-');
  await page.keyboard.press('Control+-');
  await expect.poll(async () => numbers(await viewport())[2]).toBeLessThan(fitted);
  const zoomedOut = numbers(await viewport())[2] ?? 0;
  await page.keyboard.press('Shift+2');
  await expect.poll(async () => numbers(await viewport())[2]).toBeGreaterThan(zoomedOut);
  const afterKey = await centered();
  expect(Math.abs(afterKey.dx)).toBeLessThan(1);
  expect(Math.abs(afterKey.dy)).toBeLessThan(1);

  // With focus in a Details field, Shift+2 belongs to the field and the view does not change.
  await page.keyboard.press('Control+-');
  await expect.poll(async () => numbers(await viewport())[2]).toBeLessThan(fitted);
  const field = page.getByLabel('Name', { exact: true }).first();
  await field.focus();
  const typing = await viewport();
  await page.keyboard.press('Shift+2');
  expect(await viewport()).toBe(typing);
  await expect(field).toHaveValue(/[@"2]/);
});

// #1204: Shift+1 right after the Palette Add fits (the focus is on the button); with the
// focus on the X field of Position in Details, the shortcut belongs to the field (decision 13 of #841).
test('Shift+1 after the Palette Add fits; in the Position field it belongs to the field', async ({
  page,
}) => {
  await createProject(page, 'Palette');
  await enterEdit(page);
  const host = page.locator('.canvas-host');
  await page.getByRole('button', { name: 'New container' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Home');
  await dialog.getByRole('button', { name: 'Create container' }).click();
  await expect(dialog).toBeHidden();

  await page.keyboard.press('Control+Shift+Digit9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  const add = page.getByRole('button', {
    name: 'Add to canvas: Note',
    exact: true,
  });
  await add.click();
  await expect(host).toHaveAttribute('data-components', '1');
  await expect(add).toBeFocused();

  // Zoom out; with the focus on the Palette button, the shortcut fits...
  const canvas = page.locator('main[data-canvas-area]');
  const fitAll = page.getByRole('button', { name: 'Fit all' });
  await canvas.focus();
  await page.keyboard.press('Control+-');
  await page.keyboard.press('Control+-');
  const zoomedOut = await settledViewport(page);
  await add.focus();
  await page.keyboard.press('Shift+1');
  await expect.poll(() => viewportOf(page)).not.toBe(zoomedOut);
  const byKey = await settledViewport(page);

  // ...to the same value as the Fit all button.
  await canvas.focus();
  await page.keyboard.press('Control+-');
  await page.keyboard.press('Control+-');
  await expect.poll(() => viewportOf(page)).not.toBe(byKey);
  await settledViewport(page);
  await fitAll.click();
  await expect.poll(() => viewportOf(page)).toBe(byKey);

  // With the focus on the X field of Position, Shift+1 types in the field and the view stays the same.
  await page.keyboard.press('Control+Shift+Digit3');
  await openMarkingSection(page);
  const x = page
    .locator('section[data-window="details"]')
    .getByLabel('X', { exact: true });
  await x.first().focus();
  const typing = await viewportOf(page);
  await page.keyboard.press('Shift+1');
  expect(await viewportOf(page)).toBe(typing);
  await expect(x.first()).toHaveValue(/[!1]/);
});
