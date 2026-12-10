import { expect, test, type Page } from '@playwright/test';
import { addImage, canvasPoint, drawMarking, selectedRect, type Point } from './helpers';
import { openFolderProject, readFolderMapping } from './projectFolder';
import { Fingers } from './touch';

// Stage #4733, T2: with a finger, a long press followed by a drag draws the selection rectangle,
// a long press released without moving opens the context menu, and a drag on the selected
// marking moves it (T1).

test.use({ hasTouch: true });

const FOLDER = 'mapping-touch';
const SEPARATION = 120;

/** Folder project with an image and two markings, one above the other; returns the image center. */
async function twoMarkings(
  page: Page,
): Promise<{ center: Point; upper: Point; lower: Point }> {
  await openFolderProject(page, { folder: FOLDER, create: 'Touch' });
  await addImage(page);
  const center = await canvasPoint(page);
  const upper = { x: center.x, y: center.y - SEPARATION };
  const lower = { x: center.x, y: center.y + SEPARATION };
  await drawMarking(page, upper);
  await drawMarking(page, lower);
  await expect
    .poll(async () => (await readFolderMapping(page, FOLDER)).markings.length)
    .toBe(2);
  // Back to Navigate: a finger on the image would otherwise draw.
  await page.getByRole('button', { name: 'Navigate', exact: true }).click();
  await page.keyboard.press('Escape');
  return { center, upper, lower };
}

test('a hold and drag over two markings selects both', async ({ page }) => {
  const { center } = await twoMarkings(page);
  const fingers = await Fingers.attach(page);
  await expect(page.getByText('2 items selected')).toBeHidden();
  await fingers.drag(
    { x: center.x - 100, y: center.y - 2 * SEPARATION },
    { x: center.x + 100, y: center.y + 2 * SEPARATION },
    700,
  );
  await expect(page.getByText('2 items selected').first()).toBeVisible();
});

test('a hold and release opens the context menu, and Copy reference works from it', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const { upper } = await twoMarkings(page);
  const fingers = await Fingers.attach(page);
  await fingers.hold(upper);
  const menu = page.getByRole('menu', { name: 'Canvas item menu' });
  await expect(menu).toBeVisible();
  // The release that opened the menu activated nothing.
  await page.waitForTimeout(400);
  await expect(menu).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: 'Reference copied' }),
  ).toBeHidden();

  await menu.getByRole('menuitem', { name: 'Copy reference' }).click();
  await expect(menu).toBeHidden();
  await expect(
    page.getByRole('status').filter({ hasText: 'Reference copied' }),
  ).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /^mapping:\/\/[^/]+\/m\/[0-9a-f]{8}$/,
  );
});

test('a finger drag on a selected marking moves it, and Ctrl+Z puts it back', async ({
  page,
}) => {
  const { upper } = await twoMarkings(page);
  const fingers = await Fingers.attach(page);
  const rectOf = async () => (await readFolderMapping(page, FOLDER)).markings[0]!.rect;
  const before = await rectOf();

  await fingers.tap(upper); // Selects it.
  await fingers.drag(upper, { x: upper.x + 40, y: upper.y + 10 });
  await expect.poll(async () => (await rectOf()).x).toBeGreaterThan(before.x);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await rectOf()).x).toBe(before.x);
});

test('a tap adds or removes an item once two are selected', async ({ page }) => {
  const { center, upper, lower } = await twoMarkings(page);
  // A third marking between the two, so the rectangle below takes the upper and the middle one.
  await drawMarking(page, center);
  await page.keyboard.press('Escape');
  const fingers = await Fingers.attach(page);
  await fingers.drag(
    { x: center.x - 100, y: upper.y - 60 },
    { x: center.x + 100, y: center.y + 60 },
    700,
  );
  await expect(page.getByText('2 items selected').first()).toBeVisible();
  await fingers.tap(lower); // Adds it.
  await expect(page.getByText('3 items selected').first()).toBeVisible();
  await fingers.tap(center); // Removes the middle one.
  await expect(page.getByText('2 items selected').first()).toBeVisible();
});

test('a double tap on a marking selects it', async ({ page }) => {
  const { upper } = await twoMarkings(page);
  const fingers = await Fingers.attach(page);
  await fingers.tap(upper);
  const width = (await selectedRect(page)).width;
  await page.keyboard.press('Escape');
  await fingers.tap(upper);
  await fingers.tap(upper);
  // The second tap alone would have gone up to the image: the double tap keeps the marking.
  await expect.poll(async () => (await selectedRect(page)).width).toBe(width);
});
