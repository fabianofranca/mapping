import {
  applyPackageZip,
  enterEdit,
  openMarkingSection,
  reviewPackageZip,
} from './helpers';
import {
  decodePng,
  expectHex,
  countColors,
  frameSelection,
  fuzzTolerance,
  hexAt,
  inkBox,
  isHexAt,
  parseHex,
  selectionBox,
  selectionShot,
  zoomSelectionTo,
  type DecodedImage,
  type InkBox,
} from './canvasProbe';
import { solidPng } from './png';
import { readFolderText, stubFolderPicker, writeFolderFile } from './projectFolder';
import {
  buildR25Library,
  libraryFiles,
  makeR25Root,
  removeR25Root,
} from '../support/r25Libraries';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';

// The E2E part (app + disk + canvas pixels) of manual script R25 (docs/TESTING.md, R25.1 to
// R25.60), step by step. The script's `medir`, `sonda`, `unid` and `caixa` become the helpers
// below over a decoded PNG crop of the canvas (`canvasProbe.ts`): same arithmetic, same
// coordinates (pixels of the crop; probes at `$X0 + s*u`, `$Y0 + s*v` truncated like awk's `%d`).
// Steps that need the MCP or ImageMagick over the MCP's PNG are not here. R25.3, R25.4, R25.8 and
// R25.12 are checked by `r25Sequence.spec.ts`.

test.use({ actionTimeout: 10_000, viewport: { width: 1280, height: 720 } });

/** What the script's `tinta` takes: `FUZZ` (percent, default 6) and `AREA` (pixels, default 300). */
interface InkOptions {
  readonly fuzz?: number;
  readonly area?: number;
}

/**
 * The script's `tinta`: the box of the pixels within `fuzz`% of `hex`, ignoring the 8-connected
 * components smaller than `area` pixels (the pins and the anti-aliasing specks); `null` when none.
 */
function tinta(img: DecodedImage, hex: string, options: InkOptions = {}): InkBox | null {
  const tolerance = fuzzTolerance(options.fuzz ?? 6);
  const area = options.area ?? 300;
  const { width, height, data } = img;
  const want = parseHex(hex);
  const near = new Uint8Array(width * height);
  for (let i = 0; i < near.length; i++)
    near[i] = want.every((v, k) => Math.abs(data[i * 4 + k]! - v) <= tolerance) ? 1 : 0;
  const seen = new Uint8Array(width * height);
  let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  for (let start = 0; start < near.length; start++) {
    if (!near[start] || seen[start]) continue;
    const stack = [start];
    seen[start] = 1;
    const members: number[] = [];
    while (stack.length > 0) {
      const p = stack.pop()!;
      members.push(p);
      const px = p % width;
      const py = (p - px) / width;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const q = ny * width + nx;
          if (near[q] && !seen[q]) {
            seen[q] = 1;
            stack.push(q);
          }
        }
    }
    if (members.length < area) continue;
    for (const p of members) {
      const px = p % width;
      const py = (p - px) / width;
      box = box
        ? {
            x0: Math.min(box.x0, px),
            y0: Math.min(box.y0, py),
            x1: Math.max(box.x1, px),
            y1: Math.max(box.y1, py),
          }
        : { x0: px, y0: py, x1: px, y1: py };
    }
  }
  return box
    ? { x: box.x0, y: box.y0, width: box.x1 - box.x0 + 1, height: box.y1 - box.y0 + 1 }
    : null;
}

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
  options?: InkOptions,
): Measure {
  const ink = tinta(img, hex, options);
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
    throw new Error(`probe (${u}, ${v}) units: ${(error as Error).message}`, {
      cause: error,
    });
  }
}

/** `unid`: the ink's width and height in units (with the `s` of the last `medir`). */
function unid(img: DecodedImage, m: Measure, hex: string, options?: InkOptions) {
  const ink = tinta(img, hex, options);
  if (!ink) throw new Error(`no ink ${hex} in the crop`);
  return { W: ink.width / m.s, H: ink.height / m.s, ink };
}

/** `caixa`: the ink's box and its corner in units. */
function caixa(img: DecodedImage, m: Measure, hex: string, options?: InkOptions) {
  const ink = tinta(img, hex, options);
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
        const revision = parse(
          await readFolderText(page, folder, 'mapping.json'),
        ).revision;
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
  /** Looks at the package window's count line before **Apply** (the script's "no error and no warning"). */
  onReview?: (line: Locator) => Promise<void>,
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
  if (onReview) {
    await onReview(await reviewPackageZip(page, library.name, library.zip));
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'applied' })).toBeVisible();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Close', exact: true })
      .click();
  } else await applyPackageZip(page, library.name, library.zip);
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
  library?: string,
): Promise<void> {
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  // The built-in Notes library also has a `Text`: `library` picks the region of the one to use.
  await (library ? page.getByRole('region', { name: library, exact: true }) : page)
    .getByRole('button', {
      name: new RegExp(`^Add to container ${container}: ${type}$`),
    })
    .click();
  await setPosition(page, x, y);
}

/** Reads Details' read-only **Width** x **Height** (the component's size). */
async function expectSize(page: Page, width: number, height: number): Promise<void> {
  await openMarkingSection(page);
  for (const [label, value] of [
    ['Width', width],
    ['Height', height],
  ] as const) {
    const field = page.getByRole('spinbutton', { name: label, exact: true });
    await expect(field).toHaveValue(String(value));
    await expect(field).toBeDisabled();
  }
}

/** Selects through the Tree the row whose whole name is `name` (`Text` is not `Text field`). */
async function selectRow(page: Page, name: string): Promise<void> {
  const rows = page.locator('.tree-row');
  if ((await rows.count()) === 0)
    await page.getByRole('button', { name: 'Marking tree', exact: true }).click();
  await rows
    .filter({ has: page.getByText(name, { exact: true }) })
    .first()
    .click();
}

/** Frames the marking through the Tree and zooms until its box is wider than `boxWidth` screen px. */
async function frame(page: Page, name: string, boxWidth: number): Promise<void> {
  await selectRow(page, name);
  await frameSelection(page);
  await zoomSelectionTo(page, boxWidth);
}

/**
 * Zoom with `Ctrl+=` (x1.25 per press, the script's own) until the selection box is wider than
 * `minWidth` screen px: finer than the wheel, for the pieces whose ring must stay in the canvas.
 */
async function zoomKeysTo(page: Page, minWidth: number): Promise<void> {
  for (let i = 0; i < 20; i++) {
    if ((await selectionBox(page)).w > minWidth) return;
    await page.keyboard.press('Control+=');
    await page.waitForTimeout(150);
  }
  throw new Error(`the zoom did not exceed ${minWidth} px`);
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

/** Closes the project and opens the same folder again (an OPFS folder does not enter "Recent projects"). */
async function closeAndReopen(page: Page): Promise<void> {
  await page.getByRole('button', { name: /project actions/ }).click();
  await page.getByRole('menuitem', { name: 'Close project' }).click();
  await expect(page.getByRole('heading', { name: 'Get started' })).toBeVisible();
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);
}

/** How many lines of `raw` match `pattern` (the script's `grep -c`). */
function grepCount(raw: string, pattern: RegExp): number {
  return raw.split('\n').filter((line) => pattern.test(line)).length;
}

/** Opens Settings and returns its dialog. */
async function openSettings(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Opens the window `id` from the strip when it is closed. */
async function openWindow(page: Page, id: string): Promise<void> {
  if (!(await page.locator(`[data-window="${id}"]`).isVisible()))
    await page.locator(`[data-strip-window="${id}"]`).click();
  await expect(page.locator(`[data-window="${id}"]`)).toBeVisible();
}

/** Opens a context in a new page (a serial chain shares one project). */
async function newPage(
  browser: Browser,
  baseURL: string | undefined,
  viewport = { width: 1280, height: 720 },
): Promise<Page> {
  const context = await browser.newContext({ baseURL, locale: 'en-US', viewport });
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
const M3 = 'Material 3 (Compose)';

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
    await selectRow(page, 'Navigation bar');
    const table = page.locator('[data-window="table"]');
    if (!(await table.isVisible()))
      await page.locator('[data-strip-window="table"]').click();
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
    if (previousDisk)
      expect(raw, `${step}: mapping.json does not change`).toBe(previousDisk);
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
    await selectRow(page, 'Card');
    await frameSelection(page);
    // The fit zoom leaves the ring touching the canvas edge: one `Ctrl+-` (the script's limit) brings
    // the -12 probe in, and the ring stays wider than 432 px.
    await page.keyboard.press('Control+-');
    await page.waitForTimeout(300);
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
    expect(
      card.H,
      'light-blue card H (two lines of 20 plus 8 of padding)',
    ).toBeGreaterThanOrEqual(54);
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
    await selectRow(page, 'Checkbox');
    await closeWindows(page, ['tree', 'details']);
    await frameSelection(page);
    await zoomSelectionTo(page, 580);
    const img = await crop(page);
    const purple = tinta(img, '#8E24AA')!;
    const orange = tinta(img, '#FB8C00')!;
    expect(orange.width, 'the orange strip is more than 360 px wide').toBeGreaterThan(
      360,
    );
    expect(orange.width / purple.width, 'width ratio 150/60').toBeGreaterThanOrEqual(2.4);
    expect(orange.width / purple.width).toBeLessThanOrEqual(2.6);
    expect(purple.height / purple.width).toBeGreaterThanOrEqual(0.64);
    expect(purple.height / purple.width).toBeLessThanOrEqual(0.7);
    expect(orange.height / orange.width).toBeGreaterThanOrEqual(0.25);
    expect(orange.height / orange.width).toBeLessThanOrEqual(0.29);
    expect(Math.abs(purple.height - orange.height)).toBeLessThanOrEqual(2);
    await expectDiskUnchanged('R25.11');
  });

  test('R25.13 — single line with ellipsis and two-line paragraph', async () => {
    await openWindow(page, 'details');
    await addFromPalette(page, 'Screens', 'Text', 175, 20, M3);
    await expectSize(page, 110, 142);
    await expect(page.locator('.canvas-host')).toHaveAttribute('data-components', '7');
    await closeWindows(page, ['catalog']);
    await frame(page, 'Text', 330);
    const img = await crop(page);
    const m = medir(img, '#E65100', 100, 5, 5);
    expect(m.ink.width, 'the orange ruler is more than 300 px wide').toBeGreaterThan(300);
    const line = unid(img, m, '#0D47A1', { area: 4 });
    expect(
      line.W,
      'the blue line ends at the box edge (W 85 to 100)',
    ).toBeGreaterThanOrEqual(85);
    expect(line.W).toBeLessThanOrEqual(100);
    expect(line.H, 'one line').toBeLessThanOrEqual(18);
    const paragraph = unid(img, m, '#4A148C', { area: 4 });
    expect(paragraph.H, 'two lines').toBeGreaterThanOrEqual(28);
    expect(paragraph.H).toBeLessThanOrEqual(38);
    const raw = await settled(page, FIEL);
    const disk = parse(raw);
    expect(disk.markings).toHaveLength(7);
    expect(disk.annotations.filter((a) => a.type?.typeId === 'text')).toHaveLength(1);
    previousDisk = raw;
  });

  /** The Text's annotation `values` on disk. */
  const textValues = async (): Promise<Record<string, unknown>> => {
    const disk = parse(await settled(page, FIEL));
    return disk.annotations.find((a) => a.type?.typeId === 'text')!.values!;
  };

  /** Selects the Text, frames it as R25.13 did (ruler more than 300 px) and returns to a crop. */
  async function textCrop(): Promise<{ img: DecodedImage; m: Measure }> {
    const img = await crop(page);
    return { img, m: medir(img, '#E65100', 100, 5, 5) };
  }

  test('R25.14 — maxLines through a field expression', async () => {
    await frame(page, 'Text', 330);
    const maxLines = page.getByLabel('Max lines', { exact: true });
    await maxLines.fill('3');
    await maxLines.press('Enter');
    // A click on the window title takes the focus out of the field (the shortcuts ignore it there).
    await page.locator('[data-window="details"] .tool-window-title').click();
    let shot = await textCrop();
    const three = unid(shot.img, shot.m, '#4A148C', { area: 4 });
    expect(three.H, 'three lines').toBeGreaterThanOrEqual(46);
    expect(three.H).toBeLessThanOrEqual(54);
    expect((await textValues())['maxLines']).toBe(3);
    // Empty: the component's default (2 lines) comes back and the field is saved as null.
    await frame(page, 'Text', 330);
    await maxLines.fill('');
    await maxLines.press('Enter');
    await page.locator('[data-window="details"] .tool-window-title').click();
    shot = await textCrop();
    const two = unid(shot.img, shot.m, '#4A148C', { area: 4 });
    expect(two.H, 'two lines').toBeGreaterThanOrEqual(28);
    expect(two.H).toBeLessThanOrEqual(38);
    const values = await textValues();
    expect('maxLines' in values && values['maxLines'] === null, 'maxLines is null').toBe(
      true,
    );
    previousDisk = await settled(page, FIEL);
  });

  test('R25.15 — content larger than the box in the pending items', async () => {
    await selectRow(page, 'Navigation bar');
    await page.getByRole('button', { name: 'Edit table' }).click();
    const table = page.locator('[data-window="table"]');
    await expect(table).toBeVisible();
    for (const letter of ['D', 'E', 'F', 'G', 'H']) {
      await table.getByRole('button', { name: '+ Row' }).click();
      const cell = table.getByRole('textbox', { name: /^Label \(Row \d\)$/ }).last();
      await cell.fill(letter);
      await cell.press('Enter');
    }
    const eight = await settled(page, FIEL);
    const navRect = (raw: string) => {
      const disk = parse(raw);
      const id = disk.annotations.find(
        (a) => a.type?.typeId === 'navigation-bar',
      )!.markingId;
      return disk.markings.find((m) => m.id === id)!.rect;
    };
    const items = (raw: string) =>
      (
        parse(raw).annotations.find((a) => a.type?.typeId === 'navigation-bar')!.values![
          'items'
        ] as readonly { label: string }[]
      ).map((r) => r.label);
    expect(items(eight)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    expect(navRect(eight)).toMatchObject({ width: 240, height: 180 });
    await expectSize(page, 240, 180);
    await page.locator('[data-window="details"] .tool-window-title').click();
    await page.keyboard.press('Control+Shift+5');
    const incomplete = page.locator('[data-window="incomplete"]');
    await expect(incomplete).toBeVisible();
    await expect(incomplete.getByText('The component does not fit')).toBeVisible();
    await expect(incomplete.getByText('Incomplete').first()).toBeVisible();
    // Remove the five new rows (⋮ › Remove row).
    await openWindow(page, 'table');
    for (const row of [8, 7, 6, 5, 4]) {
      await table.getByRole('button', { name: `Actions for row Row ${row}` }).click();
      await page.getByRole('menuitem', { name: 'Remove row' }).click();
    }
    await expect(table.getByText('3 rows')).toBeVisible();
    const three = await settled(page, FIEL);
    expect(items(three)).toEqual(['A', 'B', 'C']);
    expect(navRect(three)).toMatchObject({ width: 240, height: 180 });
    await expect(incomplete.getByText('The component does not fit')).toBeHidden();
    expect(three).not.toMatch(/content larger than the box/);
    await closeWindows(page, ['table', 'incomplete']);
    previousDisk = three;
  });

  test('R25.16 — the Chip', async () => {
    await openWindow(page, 'details');
    await addFromPalette(page, 'Screens', 'Chip', 20, 420, M3);
    await expectSize(page, 260, 116);
    await expect(page.getByRole('textbox', { name: 'Label', exact: true })).toHaveValue(
      'novo',
    );
    const raw = await settled(page, FIEL);
    await page.locator('[data-window="details"] .tool-window-title').click();
    await page.keyboard.press('Control+Shift+6');
    const diagnostics = page.locator('[data-window="diagnostics"]');
    await expect(diagnostics).toBeVisible();
    // Nothing for the Chip: no error or warning of its own in Diagnostics.
    await expect(diagnostics).not.toContainText(/\bChip\b/);
    await page.keyboard.press('Control+Shift+5');
    const incomplete = page.locator('[data-window="incomplete"]');
    await expect(incomplete).toBeVisible();
    // The Label is filled in, so the Chip is not among the pending items.
    await expect(incomplete).not.toContainText(/\bChip\b/);
    const disk = parse(raw);
    expect(disk.markings).toHaveLength(8);
    const chip = disk.annotations.filter((a) => a.type?.typeId === 'chip');
    expect(chip).toHaveLength(1);
    expect(chip[0]!.values).toMatchObject({ label: 'novo' });
    await expect(page.locator('.canvas-host')).toHaveAttribute('data-components', '8');
    previousDisk = raw;
  });

  // The R25.17 crop and what R25.18 to R25.20 read from it (the script keeps `i.png` and its `medir`).
  let chipShot: { img: DecodedImage; m: Measure };
  let topChipWidth = 0;
  let bottomChip = { W: 0, H: 0 };

  /** Crop of the Chip framed as R25.17 (the Tree closed), with its `medir`. */
  async function chipCrop(): Promise<{ img: DecodedImage; m: Measure }> {
    const img = await crop(page);
    const m = medir(img, '#827717', 240, 10, 10);
    return { img, m };
  }

  /** The chip boxes of a crop: the top one (`#00ACC1`, `novo`) and the bottom one (`#C0CA33`). */
  const chips = (shot: { img: DecodedImage; m: Measure }) => ({
    top: caixa(shot.img, shot.m, '#00ACC1'),
    bottom: caixa(shot.img, shot.m, '#C0CA33'),
  });

  test('R25.17 — bold in the middle of the line', async () => {
    await closeWindows(page, ['incomplete', 'diagnostics']);
    await selectRow(page, 'Chip');
    await closeWindows(page, ['tree']);
    await frameSelection(page);
    await zoomKeysTo(page, 625);
    chipShot = await chipCrop();
    const { img, m } = chipShot;
    expect(m.ink.width, 'the olive ruler is more than 576 px wide').toBeGreaterThan(576);
    expectInside(img, m.ink);
    expect(m.ratio, 'H/W of the ruler').toBeGreaterThanOrEqual(0.013);
    expect(m.ratio).toBeLessThanOrEqual(0.021);
    const normal = unid(img, m, '#455A64', { area: 4 });
    const bold = unid(img, m, '#2E7D32', { area: 4 });
    expect(normal.W, 'normal word W').toBeGreaterThanOrEqual(38);
    expect(normal.W).toBeLessThanOrEqual(58);
    expect(normal.H).toBeGreaterThanOrEqual(8);
    expect(normal.H).toBeLessThanOrEqual(12);
    expect(Math.abs(bold.H - normal.H), 'same height').toBeLessThanOrEqual(1.5);
    expect(bold.W / normal.W, 'the bold word is as wide or wider').toBeGreaterThanOrEqual(
      1,
    );
    expect(bold.W / normal.W).toBeLessThanOrEqual(1.3);
    await expectDiskUnchanged('R25.17');
  });

  test('R25.18 — the chip in the line', async () => {
    const { img, m } = chipShot;
    const { top } = chips(chipShot);
    const W = top.ink.width / m.s;
    const H = top.ink.height / m.s;
    topChipWidth = W;
    expect(W, 'chip W').toBeGreaterThanOrEqual(38);
    expect(W).toBeLessThanOrEqual(56);
    expect(H, 'chip H = 26').toBeGreaterThanOrEqual(24.5);
    expect(H).toBeLessThanOrEqual(27.5);
    expect(top.v, 'the line starts after the ruler').toBeGreaterThanOrEqual(20.5);
    expect(top.v).toBeLessThanOrEqual(23.5);
    // To the right of the two words, with a gap of 1 to 12 units.
    const bold = unid(img, m, '#2E7D32', { area: 4 });
    const boldRight = (bold.ink.x + bold.ink.width - m.X0) / m.s;
    expect(top.u - boldRight, 'gap after the bold word').toBeGreaterThanOrEqual(1);
    expect(top.u - boldRight).toBeLessThanOrEqual(12);
    // Centered on the line with the bold word.
    const boldCenter = (bold.ink.y + bold.ink.height / 2 - m.Y0) / m.s;
    expect(Math.abs(top.v + H / 2 - boldCenter)).toBeLessThanOrEqual(3);
    const probeFrom = (u: number, v: number, hex: string) => {
      const [x, y] = top.corner(u, v);
      expectHex(img, x, y, hex);
    };
    probeFrom(3, 13, '#00ACC1');
    probeFrom(W - 3, 13, '#00ACC1');
    probeFrom(W / 2, 1.5, '#00ACC1');
    probeFrom(3, 3, '#00ACC1');
    probeFrom(1, 1, '#FFFFFF');
    await expectDiskUnchanged('R25.18');
  });

  test('R25.19 — the chip that does not fit goes whole to the line below, keeping its space', async () => {
    const { img, m } = chipShot;
    const word = unid(img, m, '#880E4F', { area: 4 });
    expect(word.W, 'WWWWWW W').toBeGreaterThanOrEqual(60);
    expect(word.W).toBeLessThanOrEqual(90);
    const { bottom } = chips(chipShot);
    const W = bottom.ink.width / m.s;
    const H = bottom.ink.height / m.s;
    bottomChip = { W, H };
    expect(bottom.u, 'left edge of the box').toBeGreaterThanOrEqual(8.5);
    expect(bottom.u).toBeLessThanOrEqual(11.5);
    expect(bottom.v, 'the line below').toBeGreaterThanOrEqual(74.5);
    expect(bottom.v).toBeLessThanOrEqual(77.5);
    expect(H).toBeGreaterThanOrEqual(24.5);
    expect(H).toBeLessThanOrEqual(27.5);
    expect(W).toBeGreaterThanOrEqual(42);
    expect(W).toBeLessThanOrEqual(62);
    expect(
      W - topChipWidth,
      'the leading space stays inside the chip',
    ).toBeGreaterThanOrEqual(2);
    expect(W - topChipWidth).toBeLessThanOrEqual(7);
    for (const [u, v, hex] of [
      [3, 13, '#C0CA33'],
      [8, 13, '#C0CA33'],
      [W - 3, 13, '#C0CA33'],
      [1, 1, '#FFFFFF'],
    ] as const) {
      const [x, y] = bottom.corner(u, v);
      expectHex(img, x, y, hex);
    }
    await expectDiskUnchanged('R25.19');
  });

  test('R25.20 — a run text comes from a field', async () => {
    // Select the Chip on the canvas (the Tree is closed, as in the crop of R25.17).
    const box = (await page.locator('.canvas-host').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const label = page.getByRole('textbox', { name: 'Label', exact: true });
    await expect(label).toHaveValue('novo');
    await label.fill('novidade');
    await label.press('Enter');
    await page.locator('[data-window="details"] .tool-window-title').click();
    const shot = await chipCrop();
    const { top, bottom } = chips(shot);
    const W = top.ink.width / shot.m.s;
    expect(W / topChipWidth, 'wider with novidade').toBeGreaterThanOrEqual(1.4);
    expect(W / topChipWidth).toBeLessThanOrEqual(2);
    expect(top.ink.height / shot.m.s).toBeGreaterThanOrEqual(24.5);
    expect(top.ink.height / shot.m.s).toBeLessThanOrEqual(27.5);
    expect(top.v, 'still on the same line').toBeGreaterThanOrEqual(20.5);
    expect(top.v).toBeLessThanOrEqual(23.5);
    expect(
      Math.abs(bottom.ink.width / shot.m.s - bottomChip.W),
      'bottom chip W',
    ).toBeLessThanOrEqual(1.5);
    expect(
      Math.abs(bottom.ink.height / shot.m.s - bottomChip.H),
      'bottom chip H',
    ).toBeLessThanOrEqual(1.5);
    expect(
      parse(await settled(page, FIEL)).annotations.find((a) => a.type?.typeId === 'chip')!
        .values,
    ).toMatchObject({ label: 'novidade' });
    // Back to `novo`.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(label).toHaveValue('novidade');
    await label.fill('novo');
    await label.press('Enter');
    await page.locator('[data-window="details"] .tool-window-title').click();
    const raw = await settled(page, FIEL);
    expect(
      parse(raw).annotations.find((a) => a.type?.typeId === 'chip')!.values,
    ).toMatchObject({
      label: 'novo',
    });
    previousDisk = raw;
  });

  test('R25.21 — nothing of the rich text on disk', async () => {
    const raw = await settled(page, FIEL);
    await expect(page.locator('.canvas-host')).toHaveAttribute('data-components', '8');
    const lines = raw
      .split('\n')
      .filter((l) => /"runs"|00ACC1|C0CA33|827717|880E4F|455A64|2E7D32/.test(l));
    expect(lines, 'grep -c prints 0').toHaveLength(0);
    const disk = parse(raw);
    expect(disk.markings).toHaveLength(8);
    expect(disk.schemaVersion).toBe(30);
    const img = await crop(page);
    expect(tinta(img, '#827717'), 'the Chip is still drawn').not.toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Chain B: the `fiel-tk` project, tokens and the Drawing mode (R25.24 to R25.34).

const TK = 'fiel-tk';

test.describe('fiel-tk: tokens and drawing mode', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;
  let previousDisk = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL);
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.24 — project, library with tokens and the Card in the app', async () => {
    test.setTimeout(120_000);
    const zip = await zipOf(buildR25Library(root, 'm3-tokens'));
    await openProject(
      page,
      TK,
      { name: 'm3-tokens.zip', zip },
      { name: 'Screens', width: 300, height: 240, background: '#DDEEFF' },
      async (line) => {
        await expect(line).toHaveText(/0 error\(s\) and 0 warning\(s\)/);
        const pkg = page.getByRole('dialog', { name: /^Package/ });
        await expect(pkg).toContainText(/50 type\(s\)/);
      },
    );
    await addFromPalette(page, 'Screens', 'Card', 30, 30, M3);
    await expectSize(page, 240, 176);
    const raw = await settled(page, TK);
    await page.locator('[data-window="details"] .tool-window-title').click();
    await page.keyboard.press('Control+Shift+6');
    const diagnostics = page.locator('[data-window="diagnostics"]');
    await expect(diagnostics).toBeVisible();
    await expect(diagnostics).not.toContainText(/\bCard\b/);
    await closeWindows(page, ['diagnostics']);
    // The library lists the Modes and the tokens.
    await page
      .locator('.main-bar')
      .getByRole('button', { name: 'Specializations', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/light, dark/);
    await expect(dialog).toContainText('radius-md');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    const disk = parse(raw);
    expect(disk.schemaVersion).toBe(30);
    expect(disk.markings).toHaveLength(1);
    const spec = JSON.parse(
      await readFolderText(
        page,
        TK,
        'specs/material3-compose/material3-compose.spec.json',
      ),
    ) as { formatVersion: number; tokens: unknown };
    expect(spec.formatVersion).toBe(26);
    expect(spec.tokens).toBeTruthy();
    const card = await readFolderText(
      page,
      TK,
      'specs/material3-compose/components/card.json',
    );
    expect(card).toContain('$token');
    expect(disk.annotations.filter((a) => a.type?.typeId === 'card')).toHaveLength(1);
    previousDisk = raw;
  });

  /** Frames the Card (Tree closed, `Shift+2`, zoom until the yellow ruler is more than 300 px) and crops it. */
  async function cardCrop(): Promise<{ img: DecodedImage; m: Measure }> {
    await selectRow(page, 'Card');
    await closeWindows(page, ['tree']);
    await frameSelection(page);
    await zoomKeysTo(page, 725);
    const img = await crop(page);
    const m = medir(img, '#FFEB3B', 100, 16, 16);
    expect(m.ink.width, 'the yellow ruler is more than 300 px wide').toBeGreaterThan(300);
    expectInside(img, m.ink);
    expect(m.ratio, 'H/W of the ruler').toBeGreaterThanOrEqual(0.03);
    expect(m.ratio).toBeLessThanOrEqual(0.05);
    return { img, m };
  }

  /** The Card's probes of the `light` mode (R25.25) or the `dark` one (R25.28). */
  function expectCardMode(
    shot: { img: DecodedImage; m: Measure },
    mode: 'light' | 'dark',
  ): void {
    const { img, m } = shot;
    const primary = mode === 'light' ? '#6750A4' : '#D0BCFF';
    probe(img, m, 200, 100, primary);
    probe(img, m, 14, 14, primary);
    probe(img, m, 17, 18, '#FFEB3B');
    probe(img, m, 26, 150, mode === 'light' ? '#FFFFFF' : '#381E72');
  }

  test('R25.25 — the color, radius and spacing token in the PNG crop', async () => {
    const shot = await cardCrop();
    expectCardMode(shot, 'light');
    const { img, m } = shot;
    probe(img, m, 239, 1, '#DDEEFF');
    probe(img, m, 15, 18, '#6750A4');
    probe(img, m, 50, 15, '#6750A4');
    probe(img, m, 50, 18, '#FFEB3B');
    // No probe gives the dark mode's colors.
    expect(tinta(img, '#D0BCFF'), 'no D0BCFF').toBeNull();
    expect(tinta(img, '#381E72'), 'no 381E72').toBeNull();
    const raw = await settled(page, TK);
    expect(raw, 'mapping.json does not change').toBe(previousDisk);
  });

  test('R25.26 — the default font is the font-sans and font-mono is monospaced', async () => {
    const { img, m } = await cardCrop();
    const W = unid(img, m, '#76FF03', { fuzz: 8, area: 4 }).W;
    const i = unid(img, m, '#00E5FF', { fuzz: 8, area: 20 }).W;
    const monoI = unid(img, m, '#FF4081', { fuzz: 8, area: 20 }).W;
    const monoW = unid(img, m, '#FFAB40', { fuzz: 8, area: 100 }).W;
    const measure = (stack: string) =>
      page.evaluate(async (family) => {
        await document.fonts.load(`14px ${family}`);
        const context = document.createElement('canvas').getContext('2d')!;
        context.font = `14px ${family}`;
        return context.measureText('WWWWWWWWWW').width;
      }, stack);
    const sans = await measure('Roboto, sans-serif');
    const mono = await measure('"Mapping Mono", monospace');
    expect(
      Math.abs(W - sans),
      `W without family ~${sans} (not the built-in ~132.1)`,
    ).toBeLessThanOrEqual(3);
    expect(i, 'proportional font').toBeLessThan(W / 2);
    expect(Math.abs(monoW - mono), `W in font-mono ~${mono}`).toBeLessThanOrEqual(3);
    expect(monoI / monoW, 'monospaced').toBeGreaterThanOrEqual(0.85);
    expect(monoI / monoW).toBeLessThanOrEqual(1.05);
    expect(await settled(page, TK)).toBe(previousDisk);
  });

  test('R25.27 — nothing of the tokens in mapping.json', async () => {
    await closeAndReopen(page);
    await expect(page.locator('.canvas-host')).toHaveAttribute('data-components', '1');
    const shot = await cardCrop();
    probe(shot.img, shot.m, 200, 100, '#6750A4');
    expect(shot.m.ratio).toBeGreaterThanOrEqual(0.03);
    const raw = await settled(page, TK);
    expect(
      grepCount(raw, /"tokens"|\$token|D0BCFF|381E72|FFEB3B|00E5FF/),
      'grep -c prints 0',
    ).toBe(0);
    const disk = parse(raw);
    expect(disk.markings).toHaveLength(1);
    expect(disk.schemaVersion).toBe(30);
    previousDisk = raw;
  });

  /** Picks `label` in the select named `Drawing mode` inside `scope`. */
  async function chooseMode(scope: Locator, label: string): Promise<void> {
    await scope
      .getByRole('combobox', { name: 'Drawing mode', exact: true })
      .selectOption({ label });
  }

  test('R25.28 — change the project drawing mode', async () => {
    const settings = await openSettings(page);
    const select = settings.getByRole('combobox', { name: 'Drawing mode', exact: true });
    await expect(select.locator('option')).toHaveText(['Light', 'Dark']);
    await expect(select).toHaveValue('light');
    await chooseMode(settings, 'Dark');
    await settings.getByRole('button', { name: 'Close', exact: true }).first().click();
    await expect(settings).toBeHidden();
    const raw = await settled(page, TK);
    const shot = await cardCrop();
    expectCardMode(shot, 'dark');
    expect(tinta(shot.img, '#6750A4'), 'no 6750A4 (the light mode)').toBeNull();
    expect(grepCount(raw, /"mode": "dark"/)).toBe(1);
    expect(parse(raw).schemaVersion).toBe(30);
    previousDisk = raw;
  });

  /** Waits for "Saved" after an undo or redo and returns the disk text. */
  async function afterHistory(keys: string): Promise<string> {
    await page.locator('main[data-canvas-area]').focus();
    await page.keyboard.press(keys);
    return settled(page, TK);
  }

  test('R25.29 — undo and redo the change', async () => {
    let raw = await afterHistory('Control+z');
    expect(grepCount(raw, /drawingMode/), 'the key leaves the file').toBe(0);
    const undone = await cardCrop();
    probe(undone.img, undone.m, 200, 100, '#6750A4');
    raw = await afterHistory('Control+Shift+z');
    expect(grepCount(raw, /drawingMode/)).toBe(1);
    const shot = await cardCrop();
    probe(shot.img, shot.m, 200, 100, '#D0BCFF');
    previousDisk = raw;
  });

  test('R25.30 — the container pins the mode and the project follows', async () => {
    await selectRow(page, 'Screens');
    const field = page
      .locator('[data-window="details"]')
      .getByRole('combobox', { name: 'Drawing mode', exact: true });
    await expect(field.locator('option')).toHaveText([
      'Follow the project',
      'Light',
      'Dark',
    ]);
    await expect(field).toHaveValue('');
    await chooseMode(page.locator('[data-window="details"]'), 'Light');
    const raw = await settled(page, TK);
    const shot = await cardCrop();
    probe(shot.img, shot.m, 200, 100, '#6750A4');
    const settings = await openSettings(page);
    await expect(
      settings.getByRole('combobox', { name: 'Drawing mode', exact: true }),
    ).toHaveValue('dark');
    await settings.getByRole('button', { name: 'Close', exact: true }).first().click();
    expect(
      grepCount(raw, /"mode": "dark"|"mode": "light"/),
      'the dark project and the light container',
    ).toBe(2);
    previousDisk = raw;
  });

  test('R25.31 — go back to following the project', async () => {
    await selectRow(page, 'Screens');
    await chooseMode(page.locator('[data-window="details"]'), 'Follow the project');
    const raw = await settled(page, TK);
    const shot = await cardCrop();
    probe(shot.img, shot.m, 200, 100, '#D0BCFF');
    expect(grepCount(raw, /drawingMode/), 'only the project stores the key').toBe(1);
    previousDisk = raw;
  });

  /** `tinta` of the two Card colors on the whole canvas: the purple (`light`) and the lilac (`dark`) cards. */
  async function twoCards(): Promise<{ purple: InkBox; lilac: InkBox }> {
    await page.getByRole('button', { name: 'Fit all', exact: true }).click();
    await page.waitForTimeout(400);
    const img = await crop(page);
    const purple = tinta(img, '#6750A4');
    const lilac = tinta(img, '#D0BCFF');
    expect(purple, 'the purple Card (Screens, light)').not.toBeNull();
    expect(lilac, 'the lilac Card (Night, dark)').not.toBeNull();
    for (const box of [purple!, lilac!]) {
      expect(box.width / box.height, '240 x 176').toBeGreaterThanOrEqual(1.3);
      expect(box.width / box.height).toBeLessThanOrEqual(1.42);
    }
    // The two containers do not overlap: the Cards are side by side or one above the other.
    const apart =
      purple!.x + purple!.width <= lilac!.x ||
      lilac!.x + lilac!.width <= purple!.x ||
      purple!.y + purple!.height <= lilac!.y ||
      lilac!.y + lilac!.height <= purple!.y;
    expect(apart, 'the Cards do not overlap').toBe(true);
    return { purple: purple!, lilac: lilac! };
  }
  let twoBoxes: { purple: InkBox; lilac: InkBox };

  test('R25.32 — two modes side by side', async () => {
    const settings = await openSettings(page);
    await chooseMode(settings, 'Light');
    await settings.getByRole('button', { name: 'Close', exact: true }).first().click();
    await newContainer(page, {
      name: 'Night',
      width: 300,
      height: 240,
      background: '#DDEEFF',
    });
    await chooseMode(page.locator('[data-window="details"]'), 'Dark');
    await addFromPalette(page, 'Night', 'Card', 30, 30, M3);
    const raw = await settled(page, TK);
    await expect(page.locator('.canvas-host')).toHaveAttribute('data-components', '2');
    twoBoxes = await twoCards();
    expect(
      grepCount(raw, /"mode": "light"|"mode": "dark"/),
      'the light project and the dark Night',
    ).toBe(2);
    previousDisk = raw;
  });

  test('R25.33 — the mode survives closing and reopening', async () => {
    await closeAndReopen(page);
    await expect(page.locator('.canvas-host')).toHaveAttribute('data-components', '2');
    const boxes = await twoCards();
    // The same boxes and the same X order.
    expect(Math.sign(boxes.purple.x - boxes.lilac.x)).toBe(
      Math.sign(twoBoxes.purple.x - twoBoxes.lilac.x),
    );
    expect(boxes.purple.width).toBeCloseTo(twoBoxes.purple.width, -1);
    const settings = await openSettings(page);
    await expect(
      settings.getByRole('combobox', { name: 'Drawing mode', exact: true }),
    ).toHaveValue('light');
    await settings.getByRole('button', { name: 'Close', exact: true }).first().click();
    expect(await settled(page, TK), 'mapping.json does not change').toBe(previousDisk);
  });

  test('R25.34 — saved and undeclared mode', async () => {
    // Close the project, then change only the project's `"mode": "light"` (the Night container's stays dark).
    await page.getByRole('button', { name: /project actions/ }).click();
    await page.getByRole('menuitem', { name: 'Close project' }).click();
    await expect(page.getByRole('heading', { name: 'Get started' })).toBeVisible();
    const original = await readFolderText(page, TK, 'mapping.json');
    expect(grepCount(original, /"mode": "light"/)).toBe(1);
    await writeFolderFile(
      page,
      TK,
      'mapping.json',
      original.replace('"mode": "light"', '"mode": "solar"'),
    );
    await page.getByRole('button', { name: /Open folder/ }).click();
    await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
    await enterEdit(page);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.locator('main[data-canvas-area]').focus();
    await page.keyboard.press('Control+Shift+6');
    const diagnostics = page.locator('[data-window="diagnostics"]');
    await expect(diagnostics).toBeVisible();
    await expect(diagnostics.getByText(/mode solar not declared/)).toHaveCount(1);
    await closeWindows(page, ['diagnostics']);
    const boxes = await twoCards();
    expect(boxes.purple, 'the Screens Card stays purple').not.toBeNull();
    // Rename the Screens Card: the `solar` mode stays saved.
    await selectRow(page, 'Card');
    await openWindow(page, 'details');
    await openMarkingSection(page);
    const name = page
      .locator('[data-window="details"]')
      .getByLabel('Name', { exact: true });
    await name.fill('Main card');
    await name.press('Enter');
    const raw = await settled(page, TK);
    expect(grepCount(raw, /"mode": "solar"/), 'the solar mode stays saved').toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Chain C: the `fiel-ic` project and the icons (R25.40 to R25.42), at the script's 1591 x 1052 window.

const IC = 'fiel-ic';

test.describe('fiel-ic: icons', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;
  let previousDisk = '';
  let badge: Measure;

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL, { width: 1591, height: 1052 });
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.40 — project, library with icons and the Badge in the app', async () => {
    test.setTimeout(120_000);
    const zip = await zipOf(buildR25Library(root, 'icones-nuvem'));
    await openProject(
      page,
      IC,
      { name: 'icones-nuvem.zip', zip },
      { name: 'Screens', width: 120, height: 120, background: '#DDEEFF' },
      async (line) => {
        await expect(line).toHaveText(/0 error\(s\) and 1 warning\(s\)/);
        await expect(page.getByRole('dialog', { name: /^Package/ })).toContainText(
          /nuvem/,
        );
      },
    );
    await addFromPalette(page, 'Screens', 'Badge', 36, 36);
    await expectSize(page, 48, 48);
    const raw = await settled(page, IC);
    const disk = parse(raw);
    expect(disk.schemaVersion).toBe(30);
    expect(disk.markings).toHaveLength(1);
    expect(disk.annotations.filter((a) => a.type?.typeId === 'badge')).toHaveLength(1);
    const spec = await readFolderText(page, IC, 'specs/icons/icons.spec.json');
    expect(spec).toContain('"icons": "icons/set.json"');
    expect(await readFolderText(page, IC, 'specs/icons/icons/set.json')).toBeTruthy();
    previousDisk = raw;
  });

  test('R25.41 — the icon with the node color, in the PNG crop', async () => {
    await closeWindows(page, ['catalog']);
    await selectRow(page, 'Badge');
    await closeWindows(page, ['tree']);
    await frameSelection(page);
    await zoomKeysTo(page, 850);
    const img = await crop(page);
    badge = medir(img, '#00AA77', 17, 16, 18);
    expect(badge.ink.width, 'the check mark is more than 300 px wide').toBeGreaterThan(
      300,
    );
    expect(badge.ratio, 'H/W 12/17').toBeGreaterThanOrEqual(0.65);
    expect(badge.ratio).toBeLessThanOrEqual(0.77);
    probe(img, badge, 19.5, 26.5, '#00AA77');
    probe(img, badge, 32, 19, '#00AA77');
    probe(img, badge, 24, 12, '#DDEEFF');
    probe(img, badge, 12, 40, '#DDEEFF');
    expect(await settled(page, IC), 'mapping.json does not change').toBe(previousDisk);
  });

  test('R25.42 — change the icon through the field and the unknown icon', async () => {
    // Select the Badge on the canvas (its center) without touching zoom, pan or windows.
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const centerOfBadge = {
      x: host.x + badge.X0 + badge.s * 24,
      y: host.y + badge.Y0 + badge.s * 24,
    };
    await page.mouse.click(centerOfBadge.x, centerOfBadge.y);
    const icons = page.getByRole('group', { name: 'icon', exact: true });
    await icons.getByRole('button', { name: 'close', exact: true }).click();
    await expect(
      icons.getByRole('button', { name: 'close', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await settled(page, IC);
    let img = await crop(page);
    probe(img, badge, 24, 24, '#00AA77');
    probe(img, badge, 17, 24, '#DDEEFF');
    await page.mouse.click(centerOfBadge.x, centerOfBadge.y);
    await icons.getByRole('button', { name: 'nuvem', exact: true }).click();
    const raw = await settled(page, IC);
    img = await crop(page);
    expect(countColors(img, [[0, 170, 119]])[0], 'no pixel of the icon color').toBe(0);
    expect(grepCount(raw, /M5 12/), 'no icon path on disk').toBe(0);
    expect(grepCount(raw, /"nuvem"/)).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Chain D: the `fiel-pino` project, a square at screen size (R25.46 to R25.48).

const PINO = 'fiel-pino';

test.describe('fiel-pino: screen anchor', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;
  let previousDisk = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL);
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.46 — build the square at screen size', async () => {
    test.setTimeout(120_000);
    const zip = await zipOf(buildR25Library(root, 'm3-pino'));
    await openProject(
      page,
      PINO,
      { name: 'm3-pino.zip', zip },
      { name: 'Screens', width: 600, height: 400, background: '#FFFFFF' },
      async (line) => {
        await expect(line).toHaveText(/0 error\(s\) and 0 warning\(s\)/);
      },
    );
    await addFromPalette(page, 'Screens', 'Divider', 100, 100, M3);
    await expectSize(page, 40, 40);
    const raw = await settled(page, PINO);
    const disk = parse(raw);
    expect(disk.markings).toHaveLength(1);
    expect(disk.markings[0]!.rect).toEqual({ x: 100, y: 100, width: 40, height: 40 });
    const divider = await readFolderText(
      page,
      PINO,
      'specs/material3-compose/components/divider.json',
    );
    expect(divider).toMatch(/"formatVersion": 4/);
    expect(divider).toContain('"screen"');
    await closeWindows(page, ['catalog']);
    await selectRow(page, 'Divider');
    await closeWindows(page, ['tree']);
    await frameSelection(page);
    const box = await selectionBox(page);
    const img = await crop(page);
    const square = tinta(img, '#AA0044');
    expect(square, 'the #AA0044 square').not.toBeNull();
    const host = (await page.locator('.canvas-host').boundingBox())!;
    expect(
      Math.abs(square!.x - (box.x - host.x)),
      'at the marking top-left corner',
    ).toBeLessThanOrEqual(3);
    expect(Math.abs(square!.y - (box.y - host.y))).toBeLessThanOrEqual(3);
    previousDisk = raw;
  });

  /** The zoom label of the canvas bar (`26%`). */
  const zoomLabel = async (): Promise<string> =>
    ((await page.locator('.zoom-field').first().textContent()) ?? '').trim();

  /** Brings the selection box center to the canvas center with plain wheel pans. */
  async function panToSelection(): Promise<void> {
    const host = (await page.locator('.canvas-host').boundingBox())!;
    for (let i = 0; i < 25; i++) {
      const box = await selectionBox(page);
      const dx = box.x + box.w / 2 - (host.x + host.width / 2);
      const dy = box.y + box.h / 2 - (host.y + host.height / 2);
      if (Math.abs(dx) < 30 && Math.abs(dy) < 30) return;
      await page.mouse.move(host.x + host.width / 2, host.y + host.height / 2);
      await page.mouse.wheel(dx, dy);
      await page.waitForTimeout(150);
    }
    throw new Error('the marking did not come into view');
  }

  test('R25.47 — the square measures 40 px at 26% and at 381%', async () => {
    for (const [presses, key, label, name] of [
      [6, 'Control+-', '26%', 'p25'],
      [6, 'Control+=', '381%', 'p400'],
    ] as const) {
      await selectRow(page, 'Divider');
      await closeWindows(page, ['tree']);
      await page.keyboard.press('Control+0');
      for (let i = 0; i < presses; i++) {
        await page.keyboard.press(key);
        await page.waitForTimeout(120);
      }
      expect(await zoomLabel(), `${name}: zoom`).toBe(label);
      await panToSelection();
      const img = await crop(page);
      const m = medir(img, '#AA0044', 40, 0, 0);
      expect(m.ratio, `${name}: H/W`).toBeGreaterThanOrEqual(0.95);
      expect(m.ratio).toBeLessThanOrEqual(1.05);
      expect(Math.abs(m.ink.width - 40), `${name}: 40 px wide`).toBeLessThanOrEqual(2);
      expect(Math.abs(m.ink.height - 40), `${name}: 40 px tall`).toBeLessThanOrEqual(2);
    }
    await page.keyboard.press('Control+Shift+5');
    await expect(page.locator('[data-window="incomplete"]')).not.toContainText(
      /does not fit/,
    );
    await closeWindows(page, ['incomplete']);
    expect(await settled(page, PINO), 'mapping.json does not change').toBe(previousDisk);
  });

  test('R25.48 — a 40 x 40 marking with a component has no handles or size fields', async () => {
    await openWindow(page, 'details');
    await addFromPalette(page, 'Screens', 'Divider', 400, 300, M3);
    // Width and Height are read-only and show 40 and 40.
    await expectSize(page, 40, 40);
    const raw = await settled(page, PINO);
    expect(parse(raw).markings.map((m) => m.rect)).toContainEqual({
      x: 400,
      y: 300,
      width: 40,
      height: 40,
    });
    await closeWindows(page, ['catalog']);
    await closeWindows(page, ['tree']);
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const zoomTo = async (presses: number, key: string, label: string) => {
      await page.keyboard.press('Control+0');
      for (let i = 0; i < presses; i++) {
        await page.keyboard.press(key);
        await page.waitForTimeout(120);
      }
      expect(await zoomLabel()).toBe(label);
    };
    /** Selects the `index`-th Divider row (0 first, 1 the new one) through the Tree, closes the Tree. */
    const pick = async (index: number) => {
      await openWindow(page, 'tree');
      await page
        .locator('.tree-row')
        .filter({ has: page.getByText('Divider', { exact: true }) })
        .nth(index)
        .click();
      await closeWindows(page, ['tree']);
    };
    /** The selection box relative to the canvas crop. */
    const relBox = async () => {
      const b = await selectionBox(page);
      return { x: b.x - host.x, y: b.y - host.y, w: b.w, h: b.h };
    };
    /**
     * A resize handle is a 10 px square centered on a corner or an edge middle, with a 2 px stroke: the
     * pixels at 5 px diagonally outside the corners (and at the left and top ends of the edge middles) are
     * the stroke of a handle, and the container's white without one.
     */
    const handlePixels = (b: { x: number; y: number; w: number; h: number }) =>
      [
        [-5, -5],
        [b.w + 5, -5],
        [-5, b.h + 5],
        [b.w + 5, b.h + 5],
        [b.w / 2 - 5, -5],
        [b.w / 2 - 5, b.h + 5],
        [-5, b.h / 2 - 5],
        [b.w + 5, b.h / 2 - 5],
      ].map(([dx, dy]) => Math.round(b.x + dx!) + ',' + Math.round(b.y + dy!));
    const expectNoHandles = (
      img: DecodedImage,
      b: { x: number; y: number; w: number; h: number },
    ) => {
      for (const key of handlePixels(b)) {
        const [x, y] = key.split(',').map(Number) as [number, number];
        expectHex(img, x, y, '#FFFFFF');
      }
    };
    /** The square draws at the marking's top-left corner and measures 40 px, whatever the zoom. */
    const expectSquare = (img: DecodedImage, b: { x: number; y: number }) => {
      const x = Math.round(b.x);
      const y = Math.round(b.y);
      expectHex(img, x + 3, y + 3, '#AA0044');
      expectHex(img, x + 38, y + 38, '#AA0044');
      expect(isHexAt(img, x + 43, y + 20, '#AA0044'), 'the square ends at 40 px').toBe(
        false,
      );
      expect(isHexAt(img, x + 20, y + 43, '#AA0044')).toBe(false);
    };
    // ~51%: both markings measure 40 x scale x 0.51 and each square keeps its 40 screen px.
    await pick(1);
    await zoomTo(3, 'Control+-', '51%');
    await panToSelection();
    const second = await relBox();
    const k = second.w / 40;
    // The first Divider is at (100, 100), the new one at (400, 300): 300 and 200 container pixels apart.
    const first = {
      x: second.x - 300 * k,
      y: second.y - 200 * k,
      w: second.w,
      h: second.h,
    };
    expect(Math.abs(second.w - 34.1), '40 x 1.667 x 0.51').toBeLessThanOrEqual(1.5);
    let img = await crop(page);
    expectSquare(img, first);
    expectSquare(img, second);
    // Select again (the crop cleared it) and zoom to ~381% over the new marking.
    await page.locator('.canvas-host').click({
      position: { x: second.x + second.w / 2, y: second.y + second.h / 2 },
    });
    // ~381% over the new marking, not selected, and then selected.
    await zoomTo(6, 'Control+=', '381%');
    await panToSelection();
    const big = await relBox();
    expect(Math.abs(big.w - 254), 'about 254 px').toBeLessThanOrEqual(3);
    expect(Math.abs(big.h - 254)).toBeLessThanOrEqual(3);
    img = await crop(page);
    expectSquare(img, big);
    // Selected: the outline follows the marking and there are no handles.
    await page.locator('.canvas-host').click({
      position: { x: big.x + big.w / 2, y: big.y + big.h / 2 },
    });
    img = await decodePng(page, await selectionShot(page, { deselect: false }));
    const outline = await relBox();
    expect(Math.abs(outline.w - big.w)).toBeLessThanOrEqual(1);
    expectNoHandles(img, outline);
    const disk = parse(await settled(page, PINO));
    expect(disk.markings.map((m) => m.rect)).toContainEqual({
      x: 400,
      y: 300,
      width: 40,
      height: 40,
    });
  });
});

// ---------------------------------------------------------------------------------------------
// Chain E: the `fiel-img` project, the button in the app (R25.50).

const IMG = 'fiel-img';

test.describe('fiel-img: the button', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL);
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.50 — the button in the app', async () => {
    test.setTimeout(120_000);
    const zip = await zipOf(buildR25Library(root, 'm3-img'));
    await openProject(
      page,
      IMG,
      { name: 'm3-img.zip', zip },
      { name: 'Screens', width: 400, height: 240, background: '#FFFFFF' },
      async (line) => {
        await expect(line).toHaveText(/0 error\(s\) and 0 warning\(s\)/);
      },
    );
    await addFromPalette(page, 'Screens', 'Card', 40, 40, M3);
    await expectSize(page, 160, 48);
    const raw = await settled(page, IMG);
    const disk = parse(raw);
    expect(disk.schemaVersion).toBe(30);
    expect(disk.markings).toHaveLength(1);
    expect(disk.markings[0]!.rect).toEqual({ x: 40, y: 40, width: 160, height: 48 });
    expect(disk.annotations.filter((a) => a.type?.typeId === 'card')).toHaveLength(1);
    const spec = JSON.parse(
      await readFolderText(
        page,
        IMG,
        'specs/material3-compose/material3-compose.spec.json',
      ),
    ) as { formatVersion: number };
    expect(spec.formatVersion).toBe(26);
    const card = JSON.parse(
      await readFolderText(page, IMG, 'specs/material3-compose/components/card.json'),
    ) as { formatVersion: number };
    expect(card.formatVersion).toBe(4);
    // The drawing: lilac button, green ring outside, the shadow and `Salvar` in white.
    await closeWindows(page, ['catalog']);
    await selectRow(page, 'Card');
    await closeWindows(page, ['tree']);
    await frameSelection(page);
    await zoomKeysTo(page, 500);
    const box = await selectionBox(page);
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const img = await crop(page);
    const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, 160);
    probe(img, m, 10, 24, '#6750A4');
    probe(img, m, 150, 24, '#6750A4');
    probe(img, m, 80, -2, '#1B5E20');
    probe(img, m, -2, 24, '#1B5E20');
    probe(img, m, 80, 48 + 2, '#1B5E20');
    probe(img, m, 80, -8, '#FFFFFF');
    // The corner is round: the very corner of the box shows the ring or the page, not the fill.
    expect(isHexAt(img, ...at(m, 1, 1), '#6750A4', 8), 'rounded corner').toBe(false);
    // The shadow darkens the page below the ring (y 4, blur 8).
    const [sx, sy] = at(m, 80, 48 + 8);
    expect(isHexAt(img, sx, sy, '#FFFFFF', 2), 'the shadow below the ring').toBe(false);
    // `Salvar` in white inside the lilac button.
    let whites = 0;
    for (let y = Math.round(m.Y0 + m.s * 8); y < m.Y0 + m.s * 40; y++)
      for (let x = Math.round(m.X0 + m.s * 40); x < m.X0 + m.s * 120; x++)
        if (isHexAt(img, x, y, '#FFFFFF', 4)) whites++;
    expect(whites, 'the white text').toBeGreaterThan(200);
  });
});

// AT7-BEGIN g2
// ---------------------------------------------------------------------------------------------
// R25.76 to R25.90 (E2E steps): the Card of m3-rot (EX3), m3-sombras (MF2) and m3-just (MF5) in the app.

const G2_CARD = { x: 20, y: 20, width: 300, height: 120 };

/** The R25.72 setup: the project, the library zip and the Card added at X 20, Y 20; returns mapping.json's text. */
async function g2AddCard(
  page: Page,
  root: string,
  library: 'm3-rot' | 'm3-sombras' | 'm3-just',
  folder: string,
  height: number,
): Promise<string> {
  const zip = await zipOf(buildR25Library(root, library));
  await openProject(
    page,
    folder,
    { name: `${library}.zip`, zip },
    { name: 'Screens', width: 340, height, background: '#FFFFFF' },
    async (line) => {
      await expect(line).toHaveText(/0 error\(s\) and 0 warning\(s\)/);
    },
  );
  await addFromPalette(page, 'Screens', 'Card', 20, 20, M3);
  await expectSize(page, 300, 120);
  const raw = await settled(page, folder);
  const disk = parse(raw);
  expect(disk.markings).toHaveLength(1);
  expect(disk.markings[0]!.rect).toEqual(G2_CARD);
  const cards = disk.annotations.filter((a) => a.type?.typeId === 'card');
  expect(cards, '1 card marking').toHaveLength(1);
  const spec = JSON.parse(
    await readFolderText(
      page,
      folder,
      'specs/material3-compose/material3-compose.spec.json',
    ),
  ) as { id?: string };
  expect(spec.id).toBe('material3-compose');
  return raw;
}

/** Selects the Card through the Tree, frames it (`Shift+2`), optionally zooms, reads the box and crops it. */
async function g2CardShot(
  page: Page,
  minWidth = 0,
): Promise<{ img: DecodedImage; m: Measure }> {
  await selectRow(page, 'Card');
  await frameSelection(page);
  if (minWidth > 0) await zoomKeysTo(page, minWidth);
  const box = await selectionBox(page);
  const host = (await page.locator('.canvas-host').boundingBox())!;
  const img = await crop(page);
  const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, 300);
  return { img, m };
}

/** `unid` with the size checked against `expected` (in units, ± `tol`). */
function g2ExpectUnits(
  img: DecodedImage,
  m: Measure,
  hex: string,
  expected: { W: number; H: number },
  tol: number,
  options?: InkOptions,
): void {
  const { W, H } = unid(img, m, hex, options);
  expect(W, `${hex} W`).toBeGreaterThanOrEqual(expected.W - tol);
  expect(W, `${hex} W`).toBeLessThanOrEqual(expected.W + tol);
  expect(H, `${hex} H`).toBeGreaterThanOrEqual(expected.H - tol);
  expect(H, `${hex} H`).toBeLessThanOrEqual(expected.H + tol);
}

/** The pixel at (u, v) units has equal channels, with the red one in [min, max] (the script's gray criterion). */
function g2ExpectGray(
  img: DecodedImage,
  m: Measure,
  u: number,
  v: number,
  min: number,
  max: number,
): void {
  const [r, g, b] = parseHex(hexAt(img, ...at(m, u, v)));
  expect([r, g], `gray at (${u}, ${v}): equal channels`).toEqual([g, b]);
  expect(r).toBeGreaterThanOrEqual(min);
  expect(r).toBeLessThanOrEqual(max);
}

interface G2Line {
  readonly top: number;
  readonly bottom: number;
  readonly x0: number;
  readonly x1: number;
}

/** The red paragraph's lines: the row runs of the ink `#D32F2F`, each with its left and right pixel columns. */
function g2RedLines(img: DecodedImage): G2Line[] {
  const want = parseHex('#D32F2F');
  const tolerance = fuzzTolerance(6);
  const lines: G2Line[] = [];
  let open = false;
  for (let y = 0; y < img.height; y++) {
    let x0 = img.width;
    let x1 = -1;
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      if (want.every((v, k) => Math.abs(img.data[i + k]! - v) <= tolerance)) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
      }
    }
    if (x1 < 0) open = false;
    else if (open) {
      const last = lines[lines.length - 1]!;
      lines[lines.length - 1] = {
        top: last.top,
        bottom: y,
        x0: Math.min(last.x0, x0),
        x1: Math.max(last.x1, x1),
      };
    } else {
      lines.push({ top: y, bottom: y, x0, x1 });
      open = true;
    }
  }
  return lines;
}

/** Three lines (three, three and one word): the first two stretched to the box, the last one on the left. */
function g2ExpectThreeLines(img: DecodedImage, m: Measure): void {
  const lines = g2RedLines(img);
  expect(lines, 'three lines').toHaveLength(3);
  const [a, b, c] = lines as [G2Line, G2Line, G2Line];
  for (const line of [a, b]) {
    expect((line.x1 - line.x0 + 1) / m.s, 'a stretched line').toBeGreaterThanOrEqual(117);
    expect((line.x1 - line.x0 + 1) / m.s).toBeLessThanOrEqual(121);
  }
  expect(c.x0, 'the last line starts on the left').toBe(a.x0);
  expect((c.x1 - c.x0 + 1) / m.s, 'the one-word line is short').toBeLessThan(60);
}

test.describe('fiel-rot: size token and rotation (EX3)', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;
  let previousDisk = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL);
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.76 — the card in the app (EX3)', async () => {
    test.setTimeout(120_000);
    previousDisk = await g2AddCard(page, root, 'm3-rot', 'fiel-rot', 160);
    const { img, m } = await g2CardShot(page);
    expect(tinta(img, '#1976D2'), 'a blue bar').not.toBeNull();
    expect(tinta(img, '#D32F2F', { fuzz: 15 }), 'a red rectangle').not.toBeNull();
    // The red rectangle is rotated: its box is square (the 60 x 20 rectangle at 45 degrees).
    const red = unid(img, m, '#D32F2F', { fuzz: 15 });
    expect(Math.abs(red.W - red.H), 'rotated, not 60 x 20').toBeLessThan(2);
    expect(await settled(page, 'fiel-rot')).toBe(previousDisk);
  });

  test('R25.78 — the bar and the rotated box in the app (EX3)', async () => {
    const { img, m } = await g2CardShot(page, 600);
    expect(m.ink.width, 'the card is more than 600 px on screen').toBeGreaterThan(600);
    probe(img, m, 100, 25, '#1976D2');
    probe(img, m, 172, 25, '#FFFFFF');
    probe(img, m, 230, 70, '#D32F2F');
    probe(img, m, 244, 84, '#D32F2F');
    probe(img, m, 201, 61, '#FFFFFF');
    g2ExpectUnits(img, m, '#1976D2', { W: 150, H: 10 }, 1.5);
    g2ExpectUnits(img, m, '#D32F2F', { W: 56.5, H: 56.5 }, 1.5, { fuzz: 15 });
    expect(await settled(page, 'fiel-rot'), 'mapping.json does not change').toBe(
      previousDisk,
    );
  });
});

test.describe('fiel-sombras: shadow list and gap (MF2)', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;
  let previousDisk = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL);
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.80 — the card in the app (MF2)', async () => {
    test.setTimeout(120_000);
    previousDisk = await g2AddCard(page, root, 'm3-sombras', 'fiel-sombras', 160);
    const { img, m } = await g2CardShot(page);
    // A yellow rectangle with a blue ring and a black shadow at the bottom.
    probe(img, m, 70, 40, '#FFEB3B');
    probe(img, m, 70, 62, '#1976D2');
    g2ExpectGray(img, m, 70, 66, 0, 0x7f);
    // A red frame with round corners, open at the top under the `Nome` label.
    probe(img, m, 164, 31, '#D32F2F');
    probe(img, m, 168, 31, '#FFFFFF');
    probe(img, m, 250, 31, '#D32F2F');
    probe(img, m, 150, 30, '#FFFFFF');
    probe(img, m, 151, 60, '#D32F2F');
    expect(await settled(page, 'fiel-sombras')).toBe(previousDisk);
  });

  test('R25.82 — the shadows and the gap in the app (MF2)', async () => {
    const { img, m } = await g2CardShot(page);
    // Shadows.
    probe(img, m, 35, 40, '#FFFFFF');
    probe(img, m, 38, 40, '#1976D2');
    probe(img, m, 70, 62, '#1976D2');
    probe(img, m, 70, 40, '#FFEB3B');
    g2ExpectGray(img, m, 70, 66, 0, 0x7f);
    g2ExpectGray(img, m, 70, 72, 0xf0, 0xff);
    probe(img, m, 70, 76, '#FFFFFF');
    // Outline.
    probe(img, m, 164, 31, '#D32F2F');
    probe(img, m, 168, 31, '#FFFFFF');
    probe(img, m, 250, 31, '#D32F2F');
    probe(img, m, 150, 30, '#FFFFFF');
    probe(img, m, 151, 60, '#D32F2F');
    probe(img, m, 269, 89, '#FFFFFF');
    expect(m.s, 'the card fits whole at s about 1.76').toBeGreaterThan(1.5);
    expectInside(img, tinta(img, '#D32F2F')!);
    g2ExpectUnits(img, m, '#1976D2', { W: 68, H: 48 }, 1.5);
    g2ExpectUnits(img, m, '#D32F2F', { W: 120, H: 60 }, 1.5);
    expect(await settled(page, 'fiel-sombras'), 'mapping.json does not change').toBe(
      previousDisk,
    );
  });
});

test.describe('fiel-just: justified paragraph and composite color (MF5)', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;
  let previousDisk = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL);
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.88 — the card in the app (MF5)', async () => {
    test.setTimeout(120_000);
    previousDisk = await g2AddCard(page, root, 'm3-just', 'fiel-just', 160);
    const { img, m } = await g2CardShot(page);
    // A red paragraph on the left, a black strip on the right with a light lilac and a dark purple rectangle.
    g2ExpectThreeLines(img, m);
    expect(tinta(img, '#D32F2F', { area: 1 }), 'the red paragraph').not.toBeNull();
    probe(img, m, 230, 40, '#B3A7D1', 2);
    probe(img, m, 230, 70, '#342852', 2);
    expect(await settled(page, 'fiel-just')).toBe(previousDisk);
  });

  test('R25.90 — the same in the app, with the justified paragraph (MF5)', async () => {
    const { img, m } = await g2CardShot(page);
    probe(img, m, 230, 40, '#B3A7D1', 2);
    probe(img, m, 230, 70, '#342852', 2);
    g2ExpectThreeLines(img, m);
    g2ExpectUnits(img, m, '#D32F2F', { W: 119, H: 40 }, 2, { area: 1 });
    expect(await settled(page, 'fiel-just'), 'mapping.json does not change').toBe(
      previousDisk,
    );
  });
});
// AT7-END g2
