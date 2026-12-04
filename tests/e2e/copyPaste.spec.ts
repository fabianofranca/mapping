import { expect, test, type Page } from '@playwright/test';
import {
  addImage,
  canvasPoint,
  createProject,
  drawMarking,
  exportMapping,
  type MappingJson,
} from './helpers';

// Stage #3249, CP5: Ctrl+C copies the selection, Ctrl+V pastes it (beside the selected marking, inside the selected
// container, or beside the screens with nothing selected) and Ctrl+D duplicates, each in one undo entry.

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

/** A project with one image (400×800) and one marking drawn on it, which stays selected. */
async function withMarking(page: Page, name: string): Promise<void> {
  await createProject(page, name);
  await addImage(page);
  await drawMarking(page, await canvasPoint(page, 0.25));
}

/** The project's markings, read through Export; the dialog is closed again so the keys reach the editor. */
async function snapshot(page: Page): Promise<MappingJson> {
  const { mapping } = await exportMapping(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  return mapping;
}

const markings = async (page: Page): Promise<MappingJson['markings']> =>
  (await snapshot(page)).markings;

/** Ctrl+C, and waits for the notice: the paste compares the clipboard text with the copy, so it needs it written. */
async function copySelection(page: Page): Promise<void> {
  await page.keyboard.press('Control+C');
  await expect(page.getByText('Copied', { exact: true })).toBeVisible();
}

test('Ctrl+C and Ctrl+V paste beside the marking, as its sibling, in one undo entry', async ({
  page,
}) => {
  await withMarking(page, 'Paste beside');
  await copySelection(page);
  await page.keyboard.press('Control+V');
  await expect.poll(async () => (await markings(page)).length).toBe(2);
  const [original, pasted] = await markings(page);
  expect(pasted?.containerId).toBe(original?.containerId);
  expect(pasted?.parentId).toBe(original?.parentId);
  expect(pasted?.rect.width).toBe(original?.rect.width);
  expect(pasted?.rect.height).toBe(original?.rect.height);
  expect(pasted?.id).not.toBe(original?.id);
  await page.keyboard.press('Control+Z');
  await expect.poll(async () => (await markings(page)).length).toBe(1);
});

test('Ctrl+V with the container selected pastes inside it', async ({ page }) => {
  await withMarking(page, 'Paste inside');
  await copySelection(page);
  // A click on the image away from the marking selects the image.
  const point = await canvasPoint(page, 0.8);
  await page.mouse.click(point.x, point.y);
  await page.keyboard.press('Control+V');
  await expect.poll(async () => (await markings(page)).length).toBe(2);
  const [original, pasted] = await markings(page);
  expect(pasted?.containerId).toBe(original?.containerId);
});

test('Ctrl+V with nothing selected pastes on the canvas, beside the screen', async ({
  page,
}) => {
  await withMarking(page, 'Paste canvas');
  await copySelection(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+V');
  await expect.poll(async () => (await markings(page)).length).toBe(2);
  const mapping = await snapshot(page);
  const pasted = mapping.markings[1];
  const screen = mapping.containers[0];
  expect(pasted?.containerId).toBeNull();
  if (!pasted || !screen) throw new Error('missing items');
  const right = screen.placement.x + screen.width * screen.placement.scale;
  const bottom = screen.placement.y + screen.height * screen.placement.scale;
  const apart =
    pasted.rect.x >= right ||
    pasted.rect.x + pasted.rect.width <= screen.placement.x ||
    pasted.rect.y >= bottom ||
    pasted.rect.y + pasted.rect.height <= screen.placement.y;
  expect(apart).toBe(true);
});

test('Ctrl+D duplicates the marking and leaves the clipboard alone', async ({ page }) => {
  await withMarking(page, 'Duplicate');
  await page.evaluate(() => navigator.clipboard.writeText('kept'));
  await page.keyboard.press('Control+D');
  await expect.poll(async () => (await markings(page)).length).toBe(2);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('kept');
  await page.keyboard.press('Control+Z');
  await expect.poll(async () => (await markings(page)).length).toBe(1);
});

// CP6 (decision 16): the menus.
test('Paste from the empty-place menu lands on the canvas at the click point', async ({
  page,
}) => {
  await withMarking(page, 'Menu paste');
  await copySelection(page);
  const box = await canvasPoint(page, 0.5);
  const left = { x: box.x - 250, y: box.y };
  await page.mouse.click(left.x, left.y, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Canvas item menu' });
  await expect(menu.getByRole('menuitem', { name: /^Paste/ })).toBeEnabled();
  await menu.getByRole('menuitem', { name: /^Paste/ }).click();
  await expect.poll(async () => (await markings(page)).length).toBe(2);
  const mapping = await snapshot(page);
  const pasted = mapping.markings[1];
  const screen = mapping.containers[0];
  expect(pasted?.containerId).toBeNull();
  if (!pasted || !screen) throw new Error('missing items');
  // The click was to the left of the screen: the copy sits there, not over it.
  expect(pasted.rect.x + pasted.rect.width).toBeLessThanOrEqual(screen.placement.x);
});

test('Duplicate from the Tree row menu duplicates the marking', async ({ page }) => {
  await withMarking(page, 'Menu duplicate');
  await page
    .getByRole('button', { name: /^Actions for / })
    .last()
    .click();
  await page.getByRole('menuitem', { name: /^Duplicate/ }).click();
  await expect.poll(async () => (await markings(page)).length).toBe(2);
});
