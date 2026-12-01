import { expect, test } from '@playwright/test';
import {
  addImage,
  canvasBox,
  createProject,
  drag,
  drawMarking,
  enterEdit,
  selectedRect,
} from './helpers';

// View by default (stage #3181, decisions 1, 2 and 20): a project opens in View, and the main bar
// carries the View | Edit toggle, with only icons (and tooltips) below 1199 px.

test('the main bar at 1280×720: View pressed, the labels show, nothing overflows', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await createProject(page, 'Bar');
  const view = page.getByRole('button', { name: 'View', exact: true });
  const edit = page.getByRole('button', { name: 'Edit', exact: true });
  await expect(view).toHaveAttribute('aria-pressed', 'true');
  await expect(edit).toHaveAttribute('aria-pressed', 'false');
  await expect(view).toContainText('View');
  await expect(page.locator('.canvas-host')).toHaveAttribute('data-editing', 'false');
  await expect(
    page.locator('.main-bar').getByRole('button', { name: 'Add images' }),
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Draw', exact: true })).toHaveCount(0);
  await edit.click();
  await expect(
    page.locator('.main-bar').getByRole('button', { name: 'Add images' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Draw', exact: true })).toBeVisible();
  const overflow = await page
    .locator('.main-bar')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('the main bar at 900×720: icons only, with tooltips, no overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await createProject(page, 'Narrow');
  await enterEdit(page);
  const view = page.getByRole('button', { name: 'View', exact: true });
  const edit = page.getByRole('button', { name: 'Edit', exact: true });
  // The text stays in the DOM (the accessible name) but is not seen.
  const box = await view.boundingBox();
  expect(box?.width).toBeLessThan(40);
  await edit.hover();
  await expect(
    page.getByText('Edit', { exact: true }).locator('visible=true'),
  ).toHaveCount(1);
  const overflow = await page
    .locator('.main-bar')
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('a drag in View pans and does not move the marking', async ({ page }) => {
  await createProject(page, 'Pan');
  await addImage(page);
  const box = await canvasBox(page);
  const spot = { x: box.x + box.width / 2, y: box.y + box.height / 3 };
  await drawMarking(page, spot);
  const rect = await selectedRect(page);
  await page.getByRole('button', { name: 'View', exact: true }).click();
  const host = page.locator('.canvas-host');
  await expect(host).toHaveAttribute('data-editing', 'false');
  const viewport = await host.getAttribute('data-viewport');
  await drag(page, spot, { x: spot.x + 60, y: spot.y + 40 });
  await expect.poll(() => host.getAttribute('data-viewport')).not.toBe(viewport);
  expect(await selectedRect(page)).toEqual(rect);
});
