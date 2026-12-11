import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import {
  addImage,
  applySpecialization,
  canvasPoint,
  drawMarking,
  enterEdit,
  exportMapping,
  type MappingJson,
} from './helpers';
import { addAnnotationIn, freeLayerZip, openFreeLayerProject } from './freeLayerFixture';
import { openFolderProject } from './projectFolder';

// Stage #3869, XP3 and XP4: Ctrl+V and the menus' Paste in another project. The first tests stay in one tab (every
// project switch goes through "Close project", so the tab's copy survives); the last ones use two pages of one
// browser context and a reload, where the IndexedDB stash carries the copy.

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

const SDUI = join(process.cwd(), 'examples', 'specs', 'sdui.json');

const toast = (page: Page, text: string | RegExp) =>
  page.getByRole('status').filter({ hasText: text });

/** Keys go to the canvas: the focus may be in a field of Details. */
async function key(page: Page, combo: string): Promise<void> {
  await page.getByRole('main', { name: 'Project canvas' }).focus();
  await page.keyboard.press(combo);
}

async function snapshot(page: Page): Promise<MappingJson> {
  const { mapping } = await exportMapping(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  return mapping;
}

async function closeProject(page: Page): Promise<void> {
  await page.getByRole('button', { name: /: project actions$/ }).click();
  await page.getByRole('menuitem', { name: 'Close project', exact: true }).click();
  await expect(page.getByRole('button', { name: /New project/ })).toBeVisible();
}

/** Opens the prepared free-layer project from the home screen, without reloading the page (the copy stays). */
async function openFreeLayerHere(page: Page, name: string): Promise<void> {
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'free-layer.zip',
      mimeType: 'application/zip',
      buffer: await freeLayerZip(name),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);
}

/** A source project: a free layer, one image, one marking with one named annotation, left selected. */
async function sourceWithAnnotation(page: Page, name: string): Promise<void> {
  await openFreeLayerProject(page, name);
  await addImage(page);
  await drawMarking(page, await canvasPoint(page, 0.25));
  await addAnnotationIn(page);
  await page.getByLabel('Annotation name').fill('Note A');
  await page.getByLabel('Annotation name').press('Enter');
}

async function copySelection(page: Page): Promise<void> {
  await key(page, 'Control+C');
  await expect(toast(page, 'Copied')).toBeVisible();
}

test('a marking with its annotations pastes into another project, reusing the free layer by name, in one undo entry', async ({
  page,
}) => {
  await sourceWithAnnotation(page, 'Source');
  await copySelection(page);
  await closeProject(page);
  await openFreeLayerHere(page, 'Target');
  const before = await snapshot(page);
  expect(before.markings).toHaveLength(0);

  await key(page, 'Control+V');
  await expect.poll(async () => (await snapshot(page)).markings.length).toBe(1);
  const after = await snapshot(page);
  expect(after.annotations).toHaveLength(1);
  expect(after.annotations[0]?.name).toBe('Note A');
  // "Layer 1" came with the target: the paste reuses it instead of creating another.
  expect(after.layers).toHaveLength(before.layers.length);
  expect(after.layers.find((l) => l.id === after.annotations[0]?.layerId)?.name).toBe(
    'Layer 1',
  );

  await key(page, 'Control+Z');
  await expect.poll(async () => (await snapshot(page)).markings.length).toBe(0);
});

test('a container pastes with a new image file in the target', async ({ page }) => {
  await openFreeLayerProject(page, 'Source');
  await addImage(page);
  // A click on the image selects it.
  const point = await canvasPoint(page, 0.8);
  await page.mouse.click(point.x, point.y);
  await copySelection(page);
  await closeProject(page);
  await openFreeLayerHere(page, 'Target');

  await key(page, 'Control+V');
  await expect.poll(async () => (await snapshot(page)).containers.length).toBe(1);
  const { mapping, files } = await exportMapping(page);
  await page.keyboard.press('Escape');
  const file = mapping.containers[0]?.file;
  expect(file).toMatch(/^images\//);
  expect(files).toContain(file);
});

test('the menu Paste is enabled in another project and pastes there', async ({
  page,
}) => {
  await sourceWithAnnotation(page, 'Source');
  await copySelection(page);
  await closeProject(page);
  await openFreeLayerHere(page, 'Target');
  await addImage(page);

  const box = await canvasPoint(page, 0.5);
  await page.mouse.click(box.x - 250, box.y, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Canvas item menu' });
  const paste = menu.getByRole('menuitem', { name: /^Paste/ });
  await expect(paste).toBeEnabled();
  await paste.click();
  await expect.poll(async () => (await snapshot(page)).markings.length).toBe(1);
});

test('a specialization the target lacks is refused with its toast and nothing is written', async ({
  page,
}) => {
  await openFreeLayerProject(page, 'Source');
  await addImage(page);
  await drawMarking(page, await canvasPoint(page, 0.25));
  await applySpecialization(page, SDUI);
  await addAnnotationIn(page, 'Components');
  await page.getByRole('button', { name: /^Input/ }).click();
  await page.getByLabel('id', { exact: true }).fill('input_name');
  await page.getByLabel('id', { exact: true }).press('Enter');
  await copySelection(page);
  await closeProject(page);
  await openFreeLayerHere(page, 'Target');
  const before = await snapshot(page);

  await key(page, 'Control+V');
  await expect(toast(page, /Apply .+ in this project first\./)).toBeVisible();
  const after = await snapshot(page);
  expect(after.markings).toEqual(before.markings);
  expect(after.annotations).toEqual(before.annotations);
  await key(page, 'Control+Z');
  expect((await snapshot(page)).markings).toEqual(before.markings);
});

test('an OPFS folder project pastes its container into another project in the same tab', async ({
  page,
}) => {
  await openFolderProject(page, { folder: 'source-folder', create: 'Folder source' });
  await addImage(page);
  const point = await canvasPoint(page, 0.8);
  await page.mouse.click(point.x, point.y);
  await copySelection(page);
  await closeProject(page);
  await page.getByRole('button', { name: /New project/ }).click();
  await page.getByRole('textbox').fill('Local target');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);

  await key(page, 'Control+V');
  await expect.poll(async () => (await snapshot(page)).containers.length).toBe(1);
});

/** The container of the open project, clicked so it is the selection. */
async function copyContainer(page: Page): Promise<void> {
  await addImage(page);
  const point = await canvasPoint(page, 0.8);
  await page.mouse.click(point.x, point.y);
  await copySelection(page);
}

/** The stash is written after the toast: wait until another page of the context can read its header. */
async function waitForStash(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const dbs = await indexedDB.databases();
        return dbs.some((d) => d.name === 'mapping-copy');
      }),
    )
    .toBe(true);
}

test('a copy made in one tab pastes in another tab of the same browser, with its image', async ({
  context,
}) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await openFreeLayerProject(b, 'Target');
  await openFreeLayerProject(a, 'Source');
  await copyContainer(a);
  await waitForStash(a);

  await b.bringToFront();
  await key(b, 'Control+V');
  await expect.poll(async () => (await snapshot(b)).containers.length).toBe(1);
  const { mapping, files } = await exportMapping(b);
  await b.keyboard.press('Escape');
  const file = mapping.containers[0]?.file;
  expect(file).toMatch(/^images\//);
  expect(files).toContain(file);
});

test('after a reload the copy still pastes', async ({ page }) => {
  await openFreeLayerProject(page, 'Source');
  await copyContainer(page);
  await waitForStash(page);

  await openFreeLayerProject(page, 'Target');
  expect((await snapshot(page)).containers).toHaveLength(0);
  await key(page, 'Control+V');
  await expect.poll(async () => (await snapshot(page)).containers.length).toBe(1);
});

test('an OPFS folder source pasted from another tab is refused with paste.sourceMissing', async ({
  context,
}) => {
  const a = await context.newPage();
  await openFolderProject(a, { folder: 'source-folder', create: 'Folder source' });
  await copyContainer(a);
  await waitForStash(a);

  const b = await context.newPage();
  await openFreeLayerProject(b, 'Target');
  const before = await snapshot(b);
  await key(b, 'Control+V');
  await expect(toast(b, /cannot be read/)).toBeVisible();
  expect((await snapshot(b)).containers).toEqual(before.containers);
});
