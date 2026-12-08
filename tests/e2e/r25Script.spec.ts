import { applyPackageZip, enterEdit, openMarkingSection } from './helpers';
import {
  decodePng,
  expectHex,
  frameSelection,
  hexAt,
  inkBox,
  selectInTree,
  selectionBox,
  selectionShot,
  zoomSelectionTo,
  type DecodedImage,
  type InkBox,
} from './canvasProbe';
import { solidPng } from './png';
import { readFolderText, stubFolderPicker } from './projectFolder';
import {
  buildR25Library,
  libraryFiles,
  makeR25Root,
  removeR25Root,
} from '../support/r25Libraries';
import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';

// The E2E part (app + disk + canvas pixels) of manual script R25 (docs/TESTING.md, R25.1 to
// R25.60), step by step. The script's `medir`, `sonda`, `unid` and `caixa` become the helpers
// below over a decoded PNG crop of the canvas (`canvasProbe.ts`): same arithmetic, same
// coordinates (pixels of the crop; probes at `$X0 + s*u`, `$Y0 + s*v` truncated like awk's `%d`).
// Steps that need the MCP or ImageMagick over the MCP's PNG are not here. R25.3, R25.4, R25.8 and
// R25.12 are checked by `r25Sequence.spec.ts`.

test.use({ actionTimeout: 10_000, viewport: { width: 1280, height: 720 } });

/** The origin and scale the script's `medir` finds in a crop. */
interface Measure {
  readonly X0: number;
  readonly Y0: number;
  readonly s: number;
  /** The reference ink's `H/W`. */
  readonly ratio: number;
  readonly ink: InkBox;
}

/** `medir <png> <color> <width> <u> <v>`: the ink's width over `width` is `s`; its corner is at (u, v). */
function medir(
  img: DecodedImage,
  hex: string,
  width: number,
  u: number,
  v: number,
  tolerance?: number,
): Measure {
  const ink = inkBox(img, hex, tolerance);
  if (!ink) throw new Error(`no ink ${hex} in the crop`);
  const s = ink.width / width;
  return { X0: ink.x - u * s, Y0: ink.y - v * s, s, ratio: ink.height / ink.width, ink };
}

/** `medirsel`: `s` and the origin from the selection box ("left top width height") and the width in units. */
function medirsel(box: { x: number; y: number; w: number }, width: number): Measure {
  const s = box.w / width;
  return {
    X0: box.x,
    Y0: box.y,
    s,
    ratio: 0,
    ink: { x: box.x, y: box.y, width: box.w, height: 0 },
  };
}

/** The pixel of the script's `sonda` for (u, v) units: `%d` truncates. */
function at(m: Measure, u: number, v: number): [number, number] {
  return [Math.trunc(m.X0 + m.s * u), Math.trunc(m.Y0 + m.s * v)];
}

/** `sonda` checked against `hex` (the probe's tolerance is the script's 16 per channel). */
function probe(
  img: DecodedImage,
  m: Measure,
  u: number,
  v: number,
  hex: string,
  tolerance?: number,
): void {
  const [x, y] = at(m, u, v);
  try {
    expectHex(img, x, y, hex, tolerance);
  } catch (error) {
    throw new Error(`probe (${u}, ${v}) units: ${(error as Error).message}`);
  }
}

/** `unid`: the ink's width and height in units (with the `s` of the last `medir`). */
function unid(img: DecodedImage, m: Measure, hex: string, tolerance?: number) {
  const ink = inkBox(img, hex, tolerance);
  if (!ink) throw new Error(`no ink ${hex} in the crop`);
  return { W: ink.width / m.s, H: ink.height / m.s, ink };
}

/** `caixa`: the ink's box and its corner in units. */
function caixa(img: DecodedImage, m: Measure, hex: string, tolerance?: number) {
  const ink = inkBox(img, hex, tolerance);
  if (!ink) throw new Error(`no ink ${hex} in the crop`);
  return {
    ink,
    u: (ink.x - m.X0) / m.s,
    v: (ink.y - m.Y0) / m.s,
    /** `sonda` from the box's corner (a chip's), with `u` and `v` in units. */
    corner: (u: number, v: number): [number, number] => [
      Math.trunc(ink.x + m.s * u),
      Math.trunc(ink.y + m.s * v),
    ],
  };
}

/** A crop of the canvas, decoded (selection cleared, mouse out of the canvas). */
async function crop(page: Page): Promise<DecodedImage> {
  await page.mouse.move(2, 2);
  return decodePng(page, await selectionShot(page));
}

/** A zip of a built library folder (what **Specializations** › **Apply** takes). */
async function zipOf(dir: string): Promise<Buffer> {
  const zip = new JSZip();
  for (const [path, bytes] of libraryFiles(dir)) zip.file(path, bytes);
  return zip.generateAsync({ type: 'nodebuffer' });
}

interface DiskMarking {
  readonly id: string;
  readonly rect: { x: number; y: number; width: number; height: number };
}

interface Disk {
  readonly revision: number;
  readonly schemaVersion: number;
  readonly markings: readonly DiskMarking[];
  readonly annotations: readonly {
    readonly markingId: string;
    readonly type: { readonly typeId: string } | null;
    readonly values: Record<string, unknown> | null;
  }[];
}

const parse = (raw: string): Disk => JSON.parse(raw) as Disk;

/** Waits for "Saved" with `revision` stopped, returns mapping.json's raw text. */
async function settled(page: Page, folder: string): Promise<string> {
  let last = -1;
  let stable = 0;
  await expect
    .poll(
      async () => {
        const saved = await page.getByText('Saved', { exact: true }).first().isVisible();
        const revision = parse(await readFolderText(page, folder, 'mapping.json')).revision;
        stable = saved && revision === last ? stable + 1 : 0;
        last = revision;
        return stable;
      },
      { intervals: [200], timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(3);
  return readFolderText(page, folder, 'mapping.json');
}

interface ContainerSpec {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly background: string;
}

/** Opens `folder` (creating the project), applies the library zip and creates the container. */
async function openProject(
  page: Page,
  folder: string,
  library: { readonly name: string; readonly zip: Buffer },
  container: ContainerSpec,
): Promise<void> {
  await stubFolderPicker(page, folder);
  await page.goto('/');
  await page.getByRole('button', { name: /Open folder/ }).click();
  await page.getByRole('textbox').fill(folder);
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);
  await page
    .locator('.main-bar')
    .getByRole('button', { name: 'Specializations', exact: true })
    .click();
  await applyPackageZip(page, library.name, library.zip);
  await newContainer(page, container);
}

async function newContainer(page: Page, c: ContainerSpec): Promise<void> {
  await page.getByRole('button', { name: 'New container' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(c.name);
  await dialog.getByLabel('Preset size').selectOption({ label: 'Custom' });
  await dialog.getByLabel('Width', { exact: true }).fill(String(c.width));
  await dialog.getByLabel('Height', { exact: true }).fill(String(c.height));
  await dialog.getByLabel('Background color').fill(c.background);
  await dialog.getByRole('button', { name: 'Create container' }).click();
  await expect(dialog).toBeHidden();
}

async function setPosition(page: Page, x: number, y: number): Promise<void> {
  await openMarkingSection(page);
  for (const [label, value] of [
    ['X', x],
    ['Y', y],
  ] as const) {
    const field = page.getByRole('spinbutton', { name: label, exact: true });
    await field.fill(String(value));
    await field.press('Enter');
    await expect(field).toHaveValue(String(value));
  }
}

/** **Add to container `container`** the `type` from the Palette and sets its Position. */
async function addFromPalette(
  page: Page,
  container: string,
  type: string,
  x: number,
  y: number,
): Promise<void> {
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page
    .getByRole('button', {
      name: new RegExp(`^Add to container ${container}: ${type}$`),
    })
    .click();
  await setPosition(page, x, y);
}

/** Frames the marking through the Tree and zooms until its box is wider than `boxWidth` screen px. */
async function frame(page: Page, name: string, boxWidth: number): Promise<void> {
  await selectInTree(page, name);
  await frameSelection(page);
  await zoomSelectionTo(page, boxWidth);
}

/** Asserts the ink `m.ink` lies whole inside the crop (the script asks for the piece whole in the canvas). */
function expectInside(img: DecodedImage, ink: InkBox): void {
  expect(ink.x).toBeGreaterThan(0);
  expect(ink.y).toBeGreaterThan(0);
  expect(ink.x + ink.width).toBeLessThan(img.width);
  expect(ink.y + ink.height).toBeLessThan(img.height);
}

/** Closes the open windows `ids` (their own close button), so the canvas is as wide and tall as the script asks. */
async function closeWindows(page: Page, ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    const window = page.locator(`[data-window="${id}"]`);
    if (await window.isVisible())
      await window.getByRole('button', { name: /^Close the .* window$/ }).click();
    await expect(window).toBeHidden();
  }
}

/** Opens a context in a new page (a serial chain shares one project). */
async function newPage(
  browser: import('@playwright/test').Browser,
  baseURL: string | undefined,
): Promise<Page> {
  const context = await browser.newContext({
    baseURL,
    locale: 'en-US',
    viewport: { width: 1280, height: 720 },
  });
  return context.newPage();
}

test('canvasProbe — decodePng reads a solidPng back at a known pixel', async ({
  page,
}) => {
  await page.goto('/');
  const img = await decodePng(page, solidPng(6, 4, [18, 52, 86]));
  expect([img.width, img.height]).toEqual([6, 4]);
  expect(hexAt(img, 3, 2)).toBe('#123456');
  expect(inkBox(img, '#123456')).toEqual({ x: 0, y: 0, width: 6, height: 4 });
  expect(inkBox(img, '#FFFFFF')).toBeNull();
});

// ---------------------------------------------------------------------------------------------
// Chain A: the `fiel` project (R25.3 to R25.21).

const FIEL = 'fiel';

test.describe('fiel: faithful components', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;
  let diskAfterSetup = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    test.setTimeout(120_000);
    root = makeR25Root();
    const zip = await zipOf(buildR25Library(root, 'm3-fiel'));
    page = await newPage(browser, baseURL);
    await openProject(
      page,
      FIEL,
      { name: 'm3-fiel.zip', zip },
      { name: 'Screens', width: 560, height: 540, background: '#DDEEFF' },
    );
    await addFromPalette(page, 'Screens', 'Card', 30, 290);
    await addFromPalette(page, 'Screens', 'Text field', 20, 180);
    await addFromPalette(page, 'Screens', 'Divider', 20, 20);
    await addFromPalette(page, 'Screens', 'Navigation bar', 300, 20);
    await addFromPalette(page, 'Screens', 'List item', 300, 220);
    await addFromPalette(page, 'Screens', 'Checkbox', 300, 350);
    await selectInTree(page, 'Navigation bar');
    const table = page.locator('[data-window="table"]');
    if (!(await table.isVisible())) await page.locator('[data-strip-window="table"]').click();
    for (const letter of ['A', 'B', 'C']) {
      await table.getByRole('button', { name: '+ Row' }).click();
      const cell = table.getByRole('textbox', { name: /^Label \(Row \d\)$/ }).last();
      await cell.fill(letter);
      await cell.press('Enter');
    }
    await closeWindows(page, ['table']);
    diskAfterSetup = await settled(page, FIEL);
    expect(parse(diskAfterSetup).markings).toHaveLength(6);
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  /** mapping.json is byte-equal to the previous step's (the script's "Disk: mapping.json does not change"). */
  let previousDisk = '';
  async function expectDiskUnchanged(step: string): Promise<void> {
    const raw = await settled(page, FIEL);
    if (previousDisk) expect(raw, `${step}: mapping.json does not change`).toBe(previousDisk);
    previousDisk = raw;
  }

  test('R25.5 — cap and join in the PNG crop', async () => {
    previousDisk = diskAfterSetup;
    await frame(page, 'Divider', 360);
    const img = await crop(page);
    const m = medir(img, '#B3261E', 120, 11, 4);
    expect(m.ratio, 'H/W of the red ink').toBeGreaterThanOrEqual(0.99);
    expect(m.ratio).toBeLessThanOrEqual(1.05);
    expect(m.ink.width, 'the red ink is more than 300 px wide').toBeGreaterThan(300);
    expectInside(img, m.ink);
    const red = '#B3261E';
    const white = '#FFFFFF';
    // butt bar (center y 10): its ink starts at x 22, so (18, 10) is background.
    probe(img, m, 18, 10, white);
    probe(img, m, 17, 5.2, white);
    // round bar (center y 40).
    probe(img, m, 18, 40, red);
    probe(img, m, 17, 35.2, white);
    // square bar (center y 70).
    probe(img, m, 18, 70, red);
    probe(img, m, 17, 65.2, red);
    for (const v of [10, 40, 70]) probe(img, m, 30, v, red);
    // corners: miter, round and bevel at x = 5, 50 and 95.
    const corners: [number, string, string][] = [
      [5, red, red],
      [50, white, red],
      [95, white, white],
    ];
    for (const [x, deep, shallow] of corners) {
      probe(img, m, x + 7.1, 97.1, deep);
      probe(img, m, x + 9.2, 99.2, shallow);
    }
    await expectDiskUnchanged('R25.5');
  });

  test('R25.6 — sides: only the bottom line, in the PNG crop', async () => {
    await frame(page, 'Text field', 490);
    const img = await crop(page);
    const m = medir(img, '#6750A4', 240, 0, 53);
    expect(m.ink.width, 'the purple ink is more than 480 px wide').toBeGreaterThan(480);
    // Only a strip: H/W ~ 3/240 (the four sides would give 0.23).
    expect(m.ratio).toBeGreaterThanOrEqual(0.01);
    expect(m.ratio).toBeLessThanOrEqual(0.015);
    probe(img, m, 120, 54.5, '#6750A4');
    for (const [u, v] of [
      [1.5, 28],
      [120, 1.5],
      [238.5, 28],
    ] as const)
      probe(img, m, u, v, '#E6E0E9');
    await expectDiskUnchanged('R25.6');
  });

  test('R25.7 — the root outside ring in the PNG crop', async () => {
    await frame(page, 'Card', 405);
    const img = await crop(page);
    const m = medir(img, '#1B5E20', 216, -8, -8);
    expect(m.ink.width, 'the green ring is more than 432 px wide').toBeGreaterThan(432);
    expectInside(img, m.ink);
    expect(m.ratio, 'H/W of the ring 116/216').toBeGreaterThanOrEqual(0.52);
    expect(m.ratio).toBeLessThanOrEqual(0.55);
    for (const [u, v] of [
      [-4, 50],
      [100, -4],
      [100, 104],
    ] as const)
      probe(img, m, u, v, '#1B5E20');
    probe(img, m, 4, 50, '#FFFFFF');
    probe(img, m, 100, 50, '#FFFFFF');
    probe(img, m, -12, 50, '#DDEEFF');
    await expectDiskUnchanged('R25.7');
  });

  test('R25.9 — fill text in a hug column (two-pass measurement)', async () => {
    await frame(page, 'List item', 490);
    const img = await crop(page);
    const m = medir(img, '#6D4C41', 200, 20, 20);
    expect(m.ink.width, 'the brown ruler is more than 400 px wide').toBeGreaterThan(400);
    const card = unid(img, m, '#4FC3F7');
    expect(card.W, 'light-blue card W').toBeGreaterThanOrEqual(150);
    expect(card.W).toBeLessThanOrEqual(202);
    expect(card.H, 'light-blue card H (two lines of 20 plus 8 of padding)').toBeGreaterThanOrEqual(54);
    expect(card.H).toBeLessThanOrEqual(58);
    await expectDiskUnchanged('R25.9');
  });

  test('R25.10 — distribute fill: rows of equal heights', async () => {
    await frame(page, 'Navigation bar', 490);
    const img = await crop(page);
    const m = medir(img, '#D81B60', 220, 10, 10);
    expect(m.ink.width, 'the strips are more than 440 px wide').toBeGreaterThan(440);
    const pink = unid(img, m, '#D81B60');
    const yellow = unid(img, m, '#F9A825');
    const teal = unid(img, m, '#00897B');
    const heights = [pink.H, yellow.H, teal.H];
    for (const h of heights) {
      expect(h).toBeGreaterThanOrEqual(45.5);
      expect(h).toBeLessThanOrEqual(48);
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
    expect(yellow.W).toBeGreaterThanOrEqual(219);
    expect(yellow.W).toBeLessThanOrEqual(221);
    expect(teal.W).toBeGreaterThanOrEqual(219);
    expect(teal.W).toBeLessThanOrEqual(221);
    // Pink on top, yellow in the middle, teal at the bottom.
    expect(pink.ink.y).toBeLessThan(yellow.ink.y);
    expect(yellow.ink.y).toBeLessThan(teal.ink.y);
    await expectDiskUnchanged('R25.10');
  });

  test('R25.11 — maxWidth gives the slack back', async () => {
    await selectInTree(page, 'Checkbox');
    await closeWindows(page, ['tree', 'details']);
    await frameSelection(page);
    await zoomSelectionTo(page, 580);
    const img = await crop(page);
    const purple = inkBox(img, '#8E24AA')!;
    const orange = inkBox(img, '#FB8C00')!;
    expect(orange.width, 'the orange strip is more than 360 px wide').toBeGreaterThan(360);
    expect(orange.width / purple.width, 'width ratio 150/60').toBeGreaterThanOrEqual(2.4);
    expect(orange.width / purple.width).toBeLessThanOrEqual(2.6);
    expect(purple.height / purple.width).toBeGreaterThanOrEqual(0.64);
    expect(purple.height / purple.width).toBeLessThanOrEqual(0.7);
    expect(orange.height / orange.width).toBeGreaterThanOrEqual(0.25);
    expect(orange.height / orange.width).toBeLessThanOrEqual(0.29);
    expect(Math.abs(purple.height - orange.height)).toBeLessThanOrEqual(2);
    await expectDiskUnchanged('R25.11');
  });
});
