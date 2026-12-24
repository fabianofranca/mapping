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
import {
  filesFromDir,
  openFolderProject,
  readFolderText,
  stubFolderPicker,
  writeFolderFile,
} from './projectFolder';
import {
  buildR25Library,
  libraryFiles,
  makeR25Root,
  removeR25Root,
} from '../support/r25Libraries';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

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

/**
 * The package window's count line: no error. The warnings are the library's visual fields only the code uses
 * (`library.fieldOnlyInCode`, F1 of #5492: 201 in Material 3 after F2 and more in the test libraries' extra fields) plus
 * the step's own, which `tests/mcp/r25Script*.test.ts` count exactly.
 */
const NO_OWN_WARNING = /0 error\(s\) and \d+ warning\(s\)/;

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

/** The text of Settings › About › Copy (stage #5758): the problems and errors, with no names. */
async function report(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const about = page.getByRole('region', { name: 'About' });
  await about.getByRole('button', { name: 'Copy' }).click();
  await expect(about.getByRole('status')).toHaveText('Copied.');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  return text;
}

/**
 * A component, drawing or font line of the copied report, or a library with errors. The generated
 * `fiel` libraries have their own warnings (`library.fieldOnlyInCode`), which the report only counts.
 */
const COMPONENT_PROBLEM =
  /^- (component|drawing|font):|^- library: .*: [1-9]\d* errors?,/m;

/** Opens a context in a new page (a serial chain shares one project). */
async function newPage(
  browser: Browser,
  baseURL: string | undefined,
  viewport = { width: 1280, height: 720 },
): Promise<Page> {
  const context = await browser.newContext({
    baseURL,
    locale: 'en-US',
    viewport,
    permissions: ['clipboard-read', 'clipboard-write'],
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
    const maxLines = page.getByLabel('maxLines', { exact: true });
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
    await expect(page.getByRole('textbox', { name: 'label', exact: true })).toHaveValue(
      'novo',
    );
    const raw = await settled(page, FIEL);
    // Nothing for the Chip: no component, drawing or font problem and no library error in the report.
    expect(await report(page)).not.toMatch(COMPONENT_PROBLEM);
    await page.locator('[data-window="details"] .tool-window-title').click();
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
    await closeWindows(page, ['incomplete']);
    await selectRow(page, 'Chip · novo');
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
    const label = page.getByRole('textbox', { name: 'label', exact: true });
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
    expect(disk.schemaVersion).toBe(SCHEMA_VERSION);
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
        await expect(line).toHaveText(NO_OWN_WARNING);
        const pkg = page.getByRole('dialog', { name: /^Package/ });
        await expect(pkg).toContainText(/61 type\(s\)/);
      },
    );
    await addFromPalette(page, 'Screens', 'Card', 30, 30, M3);
    await expectSize(page, 240, 176);
    const raw = await settled(page, TK);
    await page.locator('[data-window="details"] .tool-window-title').click();
    expect(await report(page)).not.toMatch(COMPONENT_PROBLEM);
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
    expect(disk.schemaVersion).toBe(SCHEMA_VERSION);
    expect(disk.markings).toHaveLength(1);
    const spec = JSON.parse(
      await readFolderText(
        page,
        TK,
        'specs/material3-compose/material3-compose.spec.json',
      ),
    ) as { formatVersion: number; tokens: unknown };
    expect(spec.formatVersion).toBe(49);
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
    expect(disk.schemaVersion).toBe(SCHEMA_VERSION);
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
    expect(parse(raw).schemaVersion).toBe(SCHEMA_VERSION);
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
    expect(await report(page)).toContain('- drawing-mode: 1 not declared');
    await page.locator('main[data-canvas-area]').focus();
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
        await expect(line).toHaveText(NO_OWN_WARNING);
        await expect(page.getByRole('dialog', { name: /^Package/ })).toContainText(
          /nuvem/,
        );
      },
    );
    await addFromPalette(page, 'Screens', 'Badge', 36, 36);
    await expectSize(page, 48, 48);
    const raw = await settled(page, IC);
    const disk = parse(raw);
    expect(disk.schemaVersion).toBe(SCHEMA_VERSION);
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
        await expect(line).toHaveText(NO_OWN_WARNING);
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
        await expect(line).toHaveText(NO_OWN_WARNING);
      },
    );
    await addFromPalette(page, 'Screens', 'Card', 40, 40, M3);
    await expectSize(page, 160, 48);
    const raw = await settled(page, IMG);
    const disk = parse(raw);
    expect(disk.schemaVersion).toBe(SCHEMA_VERSION);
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
    expect(spec.formatVersion).toBe(49);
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

// AT7-BEGIN g1
// R25.62 and R25.64 (CF11, the measured import in the app), R25.68 and R25.70 (FX2), R25.72 and R25.74 (FX3, FX4).

const G1_TREE = (): Record<string, unknown> => {
  const node = (
    type: string,
    classes: string[],
    r: [number, number, number, number],
    label?: string,
    children: unknown[] = [],
  ): Record<string, unknown> => ({
    type,
    classes,
    rect: { x: r[0], y: r[1], width: r[2], height: r[3] },
    ...(label ? { props: { label } } : {}),
    children,
  });
  return node('main', ['page'], [0, 0, 400, 300], undefined, [
    node('div', ['card'], [20, 20, 360, 180], undefined, [
      node('button', ['btn-primary'], [36, 36, 120, 40], 'Salvar'),
      node('button', ['btn-primary'], [172, 36, 120, 40], 'Cancelar'),
    ]),
    node('div', ['x-mysterious'], [20, 220, 360, 60], undefined, [
      node('button', ['btn-primary'], [36, 230, 120, 40], 'Ajuda'),
    ]),
  ]);
};

/** R25.60's file: the root with the other nodes in pre-order as direct children, none with children. */
const g1Flat = (): Record<string, unknown> => {
  const tree = G1_TREE();
  const flat: Record<string, unknown>[] = [];
  const walk = (n: Record<string, unknown>): void => {
    for (const child of n['children'] as Record<string, unknown>[]) {
      flat.push({ ...child, children: [] });
      walk(child);
    }
  };
  walk(tree);
  return { ...tree, children: flat };
};

interface G1Disk {
  readonly containers: readonly {
    readonly id: string;
    readonly name: string;
    readonly width: number;
    readonly height: number;
    readonly file: string | null;
  }[];
  readonly markings: readonly {
    readonly id: string;
    readonly containerId: string;
    readonly parentId: string | null;
    readonly rect: { x: number; y: number; width: number; height: number };
  }[];
  readonly annotations: readonly {
    readonly markingId: string;
    readonly type: { readonly typeId: string } | null;
    readonly values: Record<string, unknown> | null;
  }[];
}

const MEASURED = 'medido-tela';

test.describe('medido-tela: the measured import in the app', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    buildR25Library(root, 'measured');
    writeFileSync(join(root, 'measured-tree.json'), JSON.stringify(G1_TREE(), null, 2));
    writeFileSync(join(root, 'measured-flat.json'), JSON.stringify(g1Flat(), null, 2));
    // R25.61, through the MCP in process: the proposal the script leaves in the project.
    // The e2e job builds only the app: build the stdio server here when its bundle is missing.
    if (!existsSync(resolve('dist-mcp/mapping-mcp.js')))
      execFileSync('npm', ['run', 'build:mcp'], { stdio: 'pipe' });
    const client = new Client({ name: 'g1', version: '0' });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [resolve('dist-mcp/mapping-mcp.js'), '--root', root],
      }),
    );
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      const first = (result.content as { type: string; text?: string }[])[0]!;
      return JSON.parse(first.text!) as Record<string, unknown>;
    };
    await call('create_project', { path: MEASURED, name: 'Measured' });
    const container = (as: string, name: string, width: number, height: number) => ({
      op: 'add_container',
      as,
      name,
      width,
      height,
      background: '#FFFFFF',
    });
    const proposed = await call('propose_changes', {
      project: MEASURED,
      title: 'Measured layout',
      operations: [
        { op: 'apply_specialization', file: 'measured' },
        container('$page', 'Page', 400, 300),
        {
          op: 'import_measured',
          container: '$page',
          system: 'dom',
          file: 'measured-tree.json',
        },
        container('$double', 'Double', 900, 600),
        {
          op: 'import_measured',
          container: '$double',
          system: 'dom',
          file: 'measured-tree.json',
          offset: { x: 100, y: 50 },
          scale: 2,
        },
        container('$flat', 'Flat', 400, 300),
        {
          op: 'import_measured',
          container: '$flat',
          system: 'dom',
          file: 'measured-flat.json',
        },
      ],
    });
    expect(proposed['valid'], JSON.stringify(proposed)).toBe(true);
    await client.close();
    page = await newPage(browser, baseURL, { width: 1591, height: 1052 });
    await openFolderProject(page, {
      folder: MEASURED,
      files: filesFromDir(join(root, MEASURED)),
    });
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.62 — review and apply the measured proposal in the app', async () => {
    await page.keyboard.press('Control+Shift+7');
    await page
      .getByRole('button', { name: /^Review/ })
      .first()
      .click();
    await page
      .getByRole('button', { name: /^Accept all changes/ })
      .first()
      .click();
    await page
      .getByRole('button', { name: /^Apply accepted/ })
      .first()
      .click();
    await expect(page.getByText(/change\(s\) applied/).first()).toBeVisible();
    await page
      .getByRole('button', { name: /^Exit review/ })
      .first()
      .click();
    const raw = await settled(page, MEASURED);
    // The report with no error.
    expect(await report(page)).toMatch(/^errors: 0$/m);
    const disk = JSON.parse(raw) as G1Disk;
    expect(disk.containers.map((c) => [c.name, c.width, c.height, c.file])).toEqual([
      ['Page', 400, 300, null],
      ['Double', 900, 600, null],
      ['Flat', 400, 300, null],
    ]);
    expect(disk.markings).toHaveLength(12);
    const sizes: Record<string, [number, number]> = {
      Card: [320, 160],
      Salvar: [120, 40],
      Cancelar: [120, 40],
      Ajuda: [120, 40],
    };
    const origins: Record<string, Record<string, [number, number]>> = {
      Page: { Card: [20, 20], Salvar: [36, 36], Cancelar: [172, 36], Ajuda: [36, 230] },
      Flat: { Card: [20, 20], Salvar: [36, 36], Cancelar: [172, 36], Ajuda: [36, 230] },
    };
    for (const c of disk.containers) {
      const inside = disk.markings.filter((m) => m.containerId === c.id);
      expect(inside, c.name).toHaveLength(4);
      const notes = inside.map((m) => ({
        m,
        a: disk.annotations.find((x) => x.markingId === m.id)!,
      }));
      expect(notes.every((n) => n.a.type !== null)).toBe(true);
      expect(notes.filter((n) => n.a.type!.typeId === 'card')).toHaveLength(1);
      expect(notes.filter((n) => n.a.type!.typeId === 'button')).toHaveLength(3);
      for (const n of notes) {
        const label =
          n.a.type!.typeId === 'card' ? 'Card' : String(n.a.values?.['label']);
        const [width, height] = sizes[label]!;
        if (n.a.type!.typeId === 'button') {
          expect(n.a.values?.['label'], c.name).toBe(label);
          // The default tone: stored empty or `neutral`.
          expect([undefined, null, 'neutral']).toContain(n.a.values?.['tone']);
        }
        const origin = origins[c.name]?.[label];
        if (origin)
          expect(n.m.rect, `${c.name} ${label}`).toEqual({
            x: origin[0],
            y: origin[1],
            width,
            height,
          });
      }
    }
  });
  test('R25.64 — the canvas draws what came', async () => {
    await closeWindows(page, ['review']);
    await page
      .getByRole('button', { name: /^Fit all/ })
      .first()
      .click();
    await selectRow(page, 'Page');
    await frameSelection(page);
    await zoomSelectionTo(page, 600);
    const box = await selectionBox(page);
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, 400);
    expect(m.s * 400).toBeGreaterThan(600);
    const img = await crop(page);
    probe(img, m, 28, 56, '#FFFFFF');
    probe(img, m, 44, 56, '#E5E7EB');
    probe(img, m, 44, 250, '#E5E7EB');
    probe(img, m, 10, 10, '#FFFFFF');
  });
});
/** `convert -crop WxH+X+Y` of a decoded crop (clipped to the image, like ImageMagick). */
function g1Sub(
  img: DecodedImage,
  x: number,
  y: number,
  w: number,
  h: number,
): DecodedImage {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const cw = Math.min(img.width, x + w) - x0;
  const ch = Math.min(img.height, y + h) - y0;
  const data = new Uint8ClampedArray(cw * ch * 4);
  for (let row = 0; row < ch; row++) {
    const from = ((y0 + row) * img.width + x0) * 4;
    data.set(img.data.subarray(from, from + cw * 4), row * cw * 4);
  }
  return { width: cw, height: ch, data };
}

/** The vertical center of the black ink (`AREA=4 tinta`) in a crop. */
function g1Center(img: DecodedImage, name: string): number {
  const ink = tinta(img, '#000000', { area: 4 });
  if (!ink) throw new Error(`no black ink in ${name}`);
  return ink.y + ink.height / 2;
}

const CAP = 'fiel-cap';

test.describe('fiel-cap: cap-middle in the app', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;
  let disk = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL, { width: 1591, height: 1052 });
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.68 — the strip in the app', async () => {
    const zip = await zipOf(buildR25Library(root, 'm3-cap'));
    await openProject(
      page,
      CAP,
      { name: 'm3-cap.zip', zip },
      { name: 'Screens', width: 300, height: 100, background: '#FFFFFF' },
      async (line) => {
        await expect(line).toHaveText(NO_OWN_WARNING);
      },
    );
    await addFromPalette(page, 'Screens', 'Card', 20, 30, M3);
    await expectSize(page, 220, 40);
    disk = await settled(page, CAP);
    const parsed = parse(disk);
    expect(parsed.markings).toHaveLength(1);
    expect(parsed.markings[0]!.rect).toEqual({ x: 20, y: 30, width: 220, height: 40 });
    expect(parsed.annotations.filter((a) => a.type?.typeId === 'card')).toHaveLength(1);
    // The gray strip with two `HHHH`: the fill between the labels and black ink in each cell.
    await closeWindows(page, ['catalog']);
    await selectRow(page, 'Card');
    await frameSelection(page);
    await zoomKeysTo(page, 500);
    const box = await selectionBox(page);
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const img = await crop(page);
    const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, 220);
    probe(img, m, 110, 4, '#CFD8DC');
    for (const [name, u] of [
      ['left', 0],
      ['right', 120],
    ] as const) {
      const x = Math.trunc(m.X0 + u * m.s);
      const cell = g1Sub(
        img,
        x,
        Math.trunc(m.Y0),
        Math.trunc(100 * m.s),
        Math.trunc(40 * m.s),
      );
      expect(tinta(cell, '#000000', { area: 4 }), `the ${name} HHHH`).not.toBeNull();
    }
  });

  test('R25.70 — the same in the app at 420%', async () => {
    await selectRow(page, 'Card');
    await frameSelection(page);
    // `Ctrl+=` (x1.25 per press) until the strip is more than 840 px and `s` is at least 4.
    for (let i = 0; i < 20 && (await selectionBox(page)).w < 880; i++) {
      await page.keyboard.press('Control+=');
      await page.waitForTimeout(150);
    }
    const box = await selectionBox(page);
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, 220);
    expect(m.s).toBeGreaterThanOrEqual(4);
    expect(m.s).toBeLessThanOrEqual(5.5);
    expect(box.w).toBeGreaterThan(840);
    const a4 = await crop(page);
    const cell = (u: number) =>
      g1Sub(a4, Math.trunc(m.X0 + u * m.s), 0, Math.trunc(100 * m.s), a4.height);
    const right = g1Center(cell(120), 'the right cell');
    expect(
      Math.abs(right - a4.height / 2),
      `cap-middle center ${right} vs ${a4.height / 2} (s ${m.s})`,
    ).toBeLessThanOrEqual(0.5 * m.s);
    // The left one (`middle`): only noted.
    expect(g1Center(cell(0), 'the left cell')).toBeGreaterThan(0);
    expect(await readFolderText(page, CAP, 'mapping.json')).toBe(disk);
  });
});
const FX = 'fiel-fx';

/** `sonda` with the script's "by eye, 1 screen px of slack": some pixel within 1 px of the point has the color. */
function g1ProbeSlack(
  img: DecodedImage,
  m: Measure,
  u: number,
  v: number,
  hex: string,
): void {
  const [x, y] = at(m, u, v);
  const hit = [-1, 0, 1].some((dy) =>
    [-1, 0, 1].some((dx) => isHexAt(img, x + dx, y + dy, hex, 16)),
  );
  expect(hit, `probe (${u}, ${v}) units near ${hex} at (${x}, ${y})`).toBe(true);
}

/** The seven points of R25.73 and R25.74 (card units) and their colors. */
const G1_FX_POINTS = [
  [25, 45, '#000000'],
  [28, 45, '#FFFFFF'],
  [32, 45, '#E0E0E0'],
  [31, 86, '#FFFFFF'],
  [60, 97, '#B3A7D1'],
  [167, 85, '#1976D2'],
  [223, 85, '#D32F2F'],
] as const;

test.describe('fiel-fx: the format 4 keys in the app', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;
  let disk = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL, { width: 1591, height: 1052 });
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.72 — the card in the app', async () => {
    const zip = await zipOf(buildR25Library(root, 'm3-fx'));
    await openProject(
      page,
      FX,
      { name: 'm3-fx.zip', zip },
      { name: 'Screens', width: 340, height: 160, background: '#FFFFFF' },
      async (line) => {
        await expect(line).toHaveText(NO_OWN_WARNING);
      },
    );
    await addFromPalette(page, 'Screens', 'Card', 20, 20, M3);
    await expectSize(page, 300, 120);
    disk = await settled(page, FX);
    const parsed = parse(disk);
    expect(parsed.markings).toHaveLength(1);
    expect(parsed.markings[0]!.rect).toEqual({ x: 20, y: 20, width: 300, height: 120 });
    expect(parsed.annotations.filter((a) => a.type?.typeId === 'card')).toHaveLength(1);
    // The drawing: detached black ring, gray rectangle, lilac rounded one, blue square left of the red one.
    await closeWindows(page, ['catalog']);
    await selectRow(page, 'Card');
    await frameSelection(page);
    await zoomKeysTo(page, 600);
    const box = await selectionBox(page);
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const img = await crop(page);
    const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, 300);
    for (const [u, v, hex] of G1_FX_POINTS) g1ProbeSlack(img, m, u, v, hex);
  });

  test('R25.74 — the same in the app', async () => {
    await selectRow(page, 'Card');
    await frameSelection(page);
    await zoomKeysTo(page, 600);
    const box = await selectionBox(page);
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const fa = await crop(page);
    const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, 300);
    for (const [u, v, hex] of G1_FX_POINTS) g1ProbeSlack(fa, m, u, v, hex);
    const ta = g1Sub(
      fa,
      Math.trunc(m.X0 + 140 * m.s),
      Math.trunc(m.Y0 + 10 * m.s),
      Math.trunc(160 * m.s),
      Math.trunc(40 * m.s),
    );
    const ink = tinta(ta, '#000000', { area: 4 });
    expect(ink, 'the cut text').not.toBeNull();
    const right = 140 + (ink!.x + ink!.width) / m.s;
    expect(right).toBeLessThanOrEqual(190.5);
    expect(right).toBeGreaterThanOrEqual(188);
    expect(await readFolderText(page, FX, 'mapping.json')).toBe(disk);
  });
});
// AT7-END g1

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
      await expect(line).toHaveText(NO_OWN_WARNING);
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

// AT7-BEGIN g3
const G3 = 'fiel-g3';

/** `convert -crop`: the units rectangle (u, v, wu, hu) of a crop, at `int(units * s)` from `int(X0 + u * s)`. */
function g3Sub(
  img: DecodedImage,
  m: Measure,
  u: number,
  v: number,
  wu: number,
  hu: number,
): DecodedImage {
  const x0 = Math.trunc(m.X0 + u * m.s);
  const y0 = Math.trunc(m.Y0 + v * m.s);
  const width = Math.trunc(wu * m.s);
  const height = Math.trunc(hu * m.s);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = ((y0 + y) * img.width + (x0 + x)) * 4;
      data.set(img.data.subarray(from, from + 4), (y * width + x) * 4);
    }
  return { width, height, data };
}

test.describe('fiel-g3: MC0 to MC4 in the app', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });
  let page: Page;
  let root: string;

  test.beforeAll(async ({ browser, baseURL }) => {
    test.setTimeout(120_000);
    root = makeR25Root();
    const zip = await zipOf(buildR25Library(root, 'm3-fiel'));
    page = await newPage(browser, baseURL);
    await openProject(
      page,
      G3,
      { name: 'm3-fiel.zip', zip },
      { name: 'Screens', width: 560, height: 540, background: '#DDEEFF' },
    );
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  /** The script's `Add to container` of one type in a new custom container, framed and measured. */
  async function g3Setup(
    container: ContainerSpec,
    type: string,
    unitsWide: number,
    minWidth: number,
  ): Promise<{ raw: string; m: Measure; img: DecodedImage }> {
    await newContainer(page, container);
    await addFromPalette(page, container.name, type, 0, 0);
    const raw = await settled(page, G3);
    await frame(page, type, minWidth);
    const box = await selectionBox(page);
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const img = await crop(page);
    const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, unitsWide);
    return { raw, m, img };
  }

  const g3Count = (raw: string, typeId: string): number =>
    parse(raw).annotations.filter((a) => a.type?.typeId === typeId).length;

  test('R25.91 — cut text and cap-middle taller than the box, in the app', async () => {
    const { raw, m, img } = await g3Setup(
      { name: 'Cuts', width: 140, height: 50, background: '#FFFFFF' },
      'Badge',
      140,
      560,
    );
    expect(m.s).toBeGreaterThan(4);
    const blue = tinta(g3Sub(img, m, 0, 25, 60, 14), '#0D47A1', { area: 4 });
    const red = tinta(g3Sub(img, m, 90, 0, 40, 50), '#B71C1C', { area: 4 });
    expect(blue, 'the short line').not.toBeNull();
    expect(red, 'the red text').not.toBeNull();
    // The H is centered in the HHHHHHH block (wider than the box); centered on the box it would be ~26.
    expect(blue!.x / m.s).toBeGreaterThanOrEqual(30.5);
    expect(blue!.x / m.s).toBeLessThanOrEqual(33.5);
    // Two lines of H (three would give ~34), at Y 12.5 to 15.5.
    expect(red!.height / m.s).toBeGreaterThanOrEqual(18.5);
    expect(red!.height / m.s).toBeLessThanOrEqual(21.5);
    expect(red!.y / m.s).toBeGreaterThanOrEqual(12.5);
    expect(red!.y / m.s).toBeLessThanOrEqual(15.5);
    expect(g3Count(raw, 'badge')).toBe(1);
  });
  test('R25.93 — baseline in the app', async () => {
    const { raw, m, img } = await g3Setup(
      { name: 'Base', width: 140, height: 80, background: '#FFFFFF' },
      'Snackbar',
      140,
      560,
    );
    const red = tinta(g3Sub(img, m, 10, 0, 40, 60), '#B71C1C', { area: 4 });
    const b2 = g3Sub(img, m, 70, 10, 60, 40);
    const blue = tinta(b2, '#0D47A1', { area: 4 });
    const green = tinta(b2, '#1B5E20', { area: 4 });
    expect(red, 'the red H').not.toBeNull();
    expect(blue, 'the blue H').not.toBeNull();
    expect(green, 'the green H').not.toBeNull();
    // A smaller blue H and a larger green one, side by side.
    expect(blue!.height).toBeLessThan(green!.height);
    expect(blue!.x).toBeLessThan(green!.x);
    // The red foot is 30 units from the node's top, in any font.
    const redFoot = (red!.y + red!.height) / m.s;
    expect(redFoot).toBeGreaterThanOrEqual(29.5);
    expect(redFoot).toBeLessThanOrEqual(30.5);
    // The blue and green feet are on the same line (without align baseline, ~7 units apart).
    const blueFoot = (blue!.y + blue!.height) / m.s;
    const greenFoot = (green!.y + green!.height) / m.s;
    expect(Math.abs(blueFoot - greenFoot)).toBeLessThanOrEqual(1);
    expect(g3Count(raw, 'snackbar')).toBe(1);
  });

  test('R25.95 — height by the lines in the app', async () => {
    await newContainer(page, {
      name: 'Lines',
      width: 440,
      height: 100,
      background: '#FFFFFF',
    });
    for (const [x, composable] of [
      [0, 'TopAppBar'],
      [150, 'CenterAlignedTopAppBar'],
      [300, 'MediumTopAppBar'],
    ] as const) {
      await addFromPalette(page, 'Lines', 'Top app bar', x, 0);
      await page
        .getByRole('combobox', { name: 'composable', exact: true })
        .selectOption(composable);
    }
    const raw = await settled(page, G3);
    await selectRow(page, 'Lines');
    await closeWindows(page, ['tree', 'details', 'catalog']);
    await frameSelection(page);
    await zoomKeysTo(page, 870);
    const box = await selectionBox(page);
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const img = await crop(page);
    const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, 440);
    expect(m.s).toBeGreaterThanOrEqual(2);
    const heights = [0, 150, 300].map((u) => {
      const ink = tinta(g3Sub(img, m, u, 0, 140, 100), '#B71C1C', { area: 4 });
      expect(ink, `red box at ${u}`).not.toBeNull();
      return ink!.height / m.s;
    });
    for (const [h, want] of [
      [heights[0]!, 48],
      [heights[1]!, 68],
      [heights[2]!, 88],
    ] as const) {
      expect(h).toBeGreaterThanOrEqual(want - 1);
      expect(h).toBeLessThanOrEqual(want + 1);
    }
    expect(g3Count(raw, 'top-app-bar')).toBe(3);
  });
  test('R25.97 — the size follows the content in the app', async () => {
    await newContainer(page, {
      name: 'Fit',
      width: 300,
      height: 200,
      background: '#FFFFFF',
    });
    await openWindow(page, 'details');
    await addFromPalette(page, 'Fit', 'Button', 20, 20);
    const rectOf = async (): Promise<DiskMarking['rect']> => {
      const disk = parse(await settled(page, G3));
      const button = disk.annotations.find((a) => a.type?.typeId === 'button')!;
      return disk.markings.find((x) => x.id === button.markingId)!.rect;
    };
    const r1 = await rectOf();
    expect(r1).toEqual({ x: 20, y: 20, width: 120, height: 40 });
    await expectSize(page, 120, 40);
    const label = page.getByRole('textbox', { name: 'contentText', exact: true });
    const longLabel = Array.from({ length: 20 }, () => 'H').join(' ');
    await label.fill(longLabel);
    await label.press('Enter');
    // Nothing else is pressed: the size follows the label by itself.
    await expect.poll(async () => (await rectOf()).height).toBeGreaterThan(40);
    const r2 = await rectOf();
    expect(r2.x).toBe(20);
    expect(r2.y).toBe(20);
    expect(r2.width).toBe(120);
    const n = (r2.height - 20) / 20;
    expect(Number.isInteger(n), 'height is 20 + 20 * n').toBe(true);
    expect(n).toBeGreaterThanOrEqual(3);
    await expectSize(page, 120, r2.height);
    await page.locator('main[data-canvas-area]').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(rectOf).toEqual(r1);
    // Label and size went back together (one undo entry).
    await expect(label).not.toHaveValue(longLabel);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(rectOf).toEqual(r2);
    await expect(label).toHaveValue(longLabel);
  });
});
// AT7-END g3

// AT7-BEGIN g4
// R25.100 to R25.105 (CF12: the aligned overlay and the slot's `clip`), in the app.
const G4 = 'fiel-alinh';

interface G4Disk {
  readonly revision: number;
  readonly containers: readonly { readonly id: string; readonly name: string }[];
  readonly markings: readonly {
    readonly id: string;
    readonly containerId: string | null;
    readonly parentId: string | null;
    readonly rect: { x: number; y: number; width: number; height: number };
  }[];
  readonly annotations: readonly {
    readonly markingId: string;
    readonly type: { readonly typeId: string } | null;
  }[];
}

const g4Parse = (raw: string): G4Disk => JSON.parse(raw) as G4Disk;

/** The points of R25.101 and R25.102 (container units): the nine marks, the empty ones and the strip. */
const G4_MARKS: readonly [number, number][] = [
  [5, 5],
  [75, 5],
  [145, 5],
  [5, 75],
  [75, 75],
  [145, 75],
  [5, 145],
  [75, 145],
  [145, 145],
];
const G4_EMPTY: readonly [number, number][] = [
  [55, 55],
  [105, 5],
  [5, 55],
  [65, 175],
  [105, 175],
  [125, 155],
  [115, 175],
];
const G4_BLUE: readonly [number, number][] = [
  [25, 175],
  [2, 152],
  [48, 198],
  [95, 175],
  [91, 152],
  [99, 198],
  [105, 155],
];

/** Selects `name` through the Tree, frames it (`Shift+2`), reads the box and then crops (no selection). */
async function g4Frame(
  page: Page,
  name: string,
  unitsWide: number,
  closed: readonly string[] = [],
): Promise<{ m: Measure; img: DecodedImage }> {
  await closeWindows(page, ['catalog']);
  await selectRow(page, name);
  await closeWindows(page, closed);
  await frameSelection(page);
  const box = await selectionBox(page);
  const host = (await page.locator('.canvas-host').boundingBox())!;
  const img = await crop(page);
  return {
    m: medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, unitsWide),
    img,
  };
}

/** The Align Card's probes of R25.101 in a crop of the app (the first mark at (8, 8) under the Incomplete indicator). */
function g4AlignProbes(img: DecodedImage, m: Measure): void {
  probe(img, m, 8, 8, '#B3261E');
  for (const [u, v] of G4_MARKS.slice(1)) probe(img, m, u, v, '#B3261E');
  for (const [u, v] of G4_EMPTY) probe(img, m, u, v, '#ECEFF1');
  for (const [u, v] of G4_BLUE) probe(img, m, u, v, '#1565C0');
}

/** **Add inside `parent`** the `type` of the Palette (the parent selected) and sets its Position. */
async function g4AddInside(
  page: Page,
  parent: string,
  type: string,
  x: number,
  y: number,
): Promise<void> {
  await closeWindows(page, ['catalog']);
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page
    .getByRole('region', { name: M3, exact: true })
    .getByRole('button', { name: new RegExp(`^Add inside ${parent}: ${type}$`) })
    .click();
  await setPosition(page, x, y);
}

test.describe('fiel-alinh: aligned overlay and clip', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });
  let page: Page;
  let root: string;
  let alignDisk = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL);
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.100 — project, library and alignment container', async () => {
    const zip = await zipOf(buildR25Library(root, 'm3-alinh'));
    await openProject(
      page,
      G4,
      { name: 'm3-alinh.zip', zip },
      { name: 'Align', width: 150, height: 200, background: '#FFFFFF' },
      async (line) => {
        await expect(line).toHaveText(NO_OWN_WARNING);
      },
    );
    await addFromPalette(page, 'Align', 'Card', 0, 0, M3);
    await expectSize(page, 150, 200);
    const raw = await settled(page, G4);
    const disk = g4Parse(raw);
    expect(disk.markings).toHaveLength(1);
    expect(disk.markings[0]!.rect).toEqual({ x: 0, y: 0, width: 150, height: 200 });
    expect(disk.annotations.filter((a) => a.type?.typeId === 'card')).toHaveLength(1);
    // The drawing: the nine red marks in a 3 x 3 lattice and the strip of three blue pieces.
    const { m, img } = await g4Frame(page, 'Card', 150);
    g4AlignProbes(img, m);
    expect(await settled(page, G4)).toBe(raw);
    alignDisk = raw;
  });

  test('R25.102 — none aligned at the nine points and stretch, in the app', async () => {
    const { m, img } = await g4Frame(page, 'Card', 150);
    // Fit selection leaves the minimap strip free (fix CL1, 1.4): the framed scale is about 8% smaller.
    expect(m.s).toBeGreaterThan(2.2);
    expect(m.s).toBeLessThan(3.5);
    g4AlignProbes(img, m);
    expect(await settled(page, G4)).toBe(alignDisk);
  });

  /** One container of R25.103: the parent, then the Spacer inside it and a second one with the parent selected again. */
  async function g4Cut(container: string, parent: string): Promise<void> {
    await newContainer(page, {
      name: container,
      width: 300,
      height: 240,
      background: '#FFFFFF',
    });
    await addFromPalette(page, container, parent, 20, 20, M3);
    await expectSize(page, 200, 160);
    await g4AddInside(page, parent, 'Spacer', 100, 60);
    await expectSize(page, 120, 40);
    await selectRow(page, parent);
    await g4AddInside(page, parent, 'Spacer', 40, 110);
    await expectSize(page, 120, 40);
  }

  /** The orange ink of the framed `parent` crop in units (box origin at its corner) and the probes of R25.105. */
  async function g4Look(parent: string, clipped: boolean): Promise<Measure> {
    const { m, img } = await g4Frame(page, parent, 200, ['tree']);
    // Fit selection leaves the minimap strip free (fix CL1, 1.4): the framed scale is smaller.
    expect(m.s).toBeGreaterThan(2.7);
    expect(m.s).toBeLessThanOrEqual(4.5);
    probe(img, m, 40, 30, '#ECEFF1');
    probe(img, m, 130, 60, '#E65100');
    probe(img, m, 170, 60, '#E65100');
    probe(img, m, 190, 60, clipped ? '#ECEFF1' : '#E65100');
    probe(img, m, 80, 110, clipped ? '#ECEFF1' : '#E65100');
    return m;
  }

  test('R25.103 — containers of the slot clip, with two children each', async () => {
    await g4Cut('Cut', 'Box');
    const cut = g4Parse(await settled(page, G4));
    await g4Cut('Loose', 'LazyColumn');
    const raw = await settled(page, G4);
    const disk = g4Parse(raw);
    const typeOf = (id: string) =>
      disk.annotations.find((a) => a.markingId === id)?.type?.typeId;
    for (const [name, parentType] of [
      ['Cut', 'box'],
      ['Loose', 'lazy-column'],
    ] as const) {
      const container = disk.containers.find((c) => c.name === name)!;
      const inside = disk.markings.filter((m) => m.containerId === container.id);
      const parents = inside.filter((m) => typeOf(m.id) === parentType);
      const spacers = inside.filter((m) => typeOf(m.id) === 'spacer');
      expect(parents, `${name}: ${parentType}`).toHaveLength(1);
      expect(inside, name).toHaveLength(3);
      expect(spacers.map((m) => [m.rect, m.parentId])).toEqual([
        [{ x: 100, y: 60, width: 120, height: 40 }, parents[0]!.id],
        [{ x: 40, y: 110, width: 120, height: 40 }, parents[0]!.id],
      ]);
    }
    expect(cut.markings.length).toBe(4);
    // Screen: the Spacer that stops at the slot's right edge (x 200) in `Cut`, both whole in `Loose`.
    const { m, img } = await g4Frame(page, 'Box', 200);
    const cutInk = unid(img, m, '#E65100');
    expect(
      Math.abs(cutInk.W - 100),
      'Cut: the Spacer stops at x 200',
    ).toBeLessThanOrEqual(2);
    probe(img, m, 40, 30, '#ECEFF1');
    probe(img, m, 80, 110, '#ECEFF1');
    const loose = await g4Frame(page, 'LazyColumn', 200);
    probe(loose.img, loose.m, 40, 30, '#ECEFF1');
    probe(loose.img, loose.m, 80, 110, '#E65100');
    probe(loose.img, loose.m, 190, 60, '#E65100');
    expect(await settled(page, G4)).toBe(raw);
  });

  test('R25.105 — the slot clip in the app', async () => {
    const before = await settled(page, G4);
    await g4Look('Box', true);
    await g4Look('LazyColumn', false);
    expect(await settled(page, G4)).toBe(before);
  });
});
// AT7-END g4

// AT7-BEGIN g5
// R25.109, R25.114, R25.118 and R25.120 (CF13: grid and weights; CF14: intrinsic sizes), in the app.
const G5_GRADE = 'fiel-grade';
const G5_INTR = 'fiel-intr';

interface G5Disk {
  readonly schemaVersion: number;
  readonly revision: number;
  readonly containers: readonly { readonly id: string; readonly name: string }[];
  readonly markings: readonly {
    readonly id: string;
    readonly containerId: string | null;
    readonly rect: { x: number; y: number; width: number; height: number };
  }[];
  readonly annotations: readonly {
    readonly markingId: string;
    readonly type: { readonly typeId: string } | null;
    readonly values?: Record<string, unknown>;
  }[];
}

const g5Parse = (raw: string): G5Disk => JSON.parse(raw) as G5Disk;

/** The marking of `typeId` in the container named `container`: its rect and annotation values. */
function g5Marking(disk: G5Disk, container: string, typeId: string) {
  const containerId = disk.containers.find((c) => c.name === container)!.id;
  const marking = disk.markings.find((m) => m.containerId === containerId)!;
  const annotation = disk.annotations.find(
    (a) => a.markingId === marking.id && a.type?.typeId === typeId,
  );
  return { rect: marking.rect, annotation };
}

/** The script's `sonda` at the points of R25.110, R25.111, R25.112 (container units) over a crop of the app. */
const G5_GRID: readonly [number, number, string][] = [
  [55, 20, '#B3261E'],
  [99, 20, '#B3261E'],
  [101, 20, '#ECEFF1'],
  [105, 20, '#ECEFF1'],
  [130, 20, '#1565C0'],
  [55, 35, '#ECEFF1'],
  [55, 50, '#1B5E20'],
  [130, 50, '#ECEFF1'],
  [105, 50, '#ECEFF1'],
  [55, 80, '#E65100'],
  [105, 80, '#ECEFF1'],
  [130, 80, '#4A148C'],
  [55, 95, '#ECEFF1'],
];
const G5_ADAPTIVE: readonly [number, number, string][] = [
  [64, 10, '#1565C0'],
  [127, 10, '#1565C0'],
  [129, 10, '#ECEFF1'],
  [132, 10, '#ECEFF1'],
  [200, 10, '#1565C0'],
  [268, 10, '#ECEFF1'],
  [340, 10, '#1565C0'],
  [64, 24, '#ECEFF1'],
  [64, 38, '#1565C0'],
  [64, 66, '#1565C0'],
  [200, 66, '#ECEFF1'],
  [340, 66, '#ECEFF1'],
];
const G5_WEIGHTS: readonly [number, number, string][] = [
  [25, 15, '#B3261E'],
  [47, 15, '#B3261E'],
  [53, 15, '#1565C0'],
  [100, 15, '#1565C0'],
  [147, 15, '#1565C0'],
  [153, 15, '#1B5E20'],
  [175, 15, '#1B5E20'],
];

/** Selects `name` through the Tree, frames it (`Shift+2`), reads the box and then crops (no selection). */
async function g5Frame(
  page: Page,
  name: string,
  unitsWide: number,
): Promise<{ m: Measure; img: DecodedImage }> {
  await closeWindows(page, ['catalog']);
  await selectRow(page, name);
  await frameSelection(page);
  const box = await selectionBox(page);
  const host = (await page.locator('.canvas-host').boundingBox())!;
  const img = await crop(page);
  return {
    m: medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, unitsWide),
    img,
  };
}

/** The runs of the cyan ink along the row `y` of the crop (the script's "scan one row through the middle"). */
function g5Runs(img: DecodedImage, y: number): { x: number; width: number }[] {
  const tolerance = fuzzTolerance(6);
  const want = parseHex('#4FC3F7');
  const runs: { x: number; width: number }[] = [];
  let start = -1;
  for (let x = 0; x <= img.width; x++) {
    const on =
      x < img.width &&
      want.every(
        (v, k) => Math.abs(img.data[(y * img.width + x) * 4 + k]! - v) <= tolerance,
      );
    if (on && start < 0) start = x;
    if (!on && start >= 0) {
      runs.push({ x: start, width: x - start });
      start = -1;
    }
  }
  return runs;
}

/** The three equal segments of the Navigation bar in a crop: widths equal (±2 px), gaps of 4 · s (±2 px). */
function g5Segments(img: DecodedImage, m: Measure): void {
  const [, y] = at(m, 0, 12);
  const runs = g5Runs(img, y).filter((r) => r.width > m.s * 10);
  expect(runs, 'three cyan segments').toHaveLength(3);
  const [a, b, c] = runs as [(typeof runs)[0], (typeof runs)[0], (typeof runs)[0]];
  expect(Math.abs(a.width - b.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(b.width - c.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(b.x - (a.x + a.width) - 4 * m.s)).toBeLessThanOrEqual(2);
  expect(Math.abs(c.x - (b.x + b.width) - 4 * m.s)).toBeLessThanOrEqual(2);
}

/** The part of a crop that holds the framed marking (`units` wide and high): the neighbors stay out of the ink. */
function g5Within(
  img: DecodedImage,
  m: Measure,
  unitsWide: number,
  unitsHigh: number,
): { img: DecodedImage; m: Measure } {
  const x0 = Math.max(0, Math.floor(m.X0));
  const y0 = Math.max(0, Math.floor(m.Y0));
  const width = Math.min(img.width - x0, Math.ceil(m.s * unitsWide) + 1);
  const height = Math.min(img.height - y0, Math.ceil(m.s * unitsHigh) + 1);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let k = 0; k < 4; k++)
        data[(y * width + x) * 4 + k] =
          img.data[((y0 + y) * img.width + x0 + x) * 4 + k]!;
  return {
    img: { width, height, data },
    m: { ...m, X0: m.X0 - x0, Y0: m.Y0 - y0 },
  };
}

test.describe('fiel-grade: grid and weights', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });
  let page: Page;
  let root: string;
  let gradeDisk = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL);
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.109 — project, library and grid containers in the app', async () => {
    const zip = await zipOf(buildR25Library(root, 'm3-grade'));
    await openProject(
      page,
      G5_GRADE,
      { name: 'm3-grade.zip', zip },
      { name: 'Grid', width: 160, height: 100, background: '#FFFFFF' },
      async (line) => {
        await expect(line).toHaveText(NO_OWN_WARNING);
      },
    );
    await addFromPalette(page, 'Grid', 'Card', 0, 0, M3);
    await expectSize(page, 160, 100);
    const more: [string, number, number, string, string][] = [
      ['Adaptive', 400, 76, 'Box', 'box'],
      ['Weights', 200, 30, 'LazyColumn', 'lazy-column'],
      ['Segments', 300, 60, 'Navigation bar', 'navigation-bar'],
    ];
    for (const [name, width, height, type] of more) {
      await newContainer(page, { name, width, height, background: '#FFFFFF' });
      await addFromPalette(page, name, type, 0, 0, M3);
      await expectSize(page, width, height);
    }
    // The Navigation bar is selected: the three rows of Items.
    await page.getByRole('button', { name: 'Edit table' }).click();
    const table = page.locator('[data-window="table"]');
    await expect(table).toBeVisible();
    for (const label of ['A', 'BBBBBBBB', 'CC']) {
      await table.getByRole('button', { name: '+ Row' }).click();
      const cell = table.getByRole('textbox', { name: /^Label \(Row \d\)$/ }).last();
      await cell.fill(label);
      await cell.press('Enter');
    }
    const raw = await settled(page, G5_GRADE);
    const disk = g5Parse(raw);
    expect(disk.schemaVersion).toBe(SCHEMA_VERSION);
    expect(disk.markings).toHaveLength(4);
    const cases: [string, string, number, number][] = [
      ['Grid', 'card', 160, 100],
      ['Adaptive', 'box', 400, 76],
      ['Weights', 'lazy-column', 200, 30],
      ['Segments', 'navigation-bar', 300, 60],
    ];
    for (const [container, typeId, width, height] of cases) {
      const { rect, annotation } = g5Marking(disk, container, typeId);
      expect(annotation, `${container} annotation`).toBeDefined();
      expect(rect).toEqual({ x: 0, y: 0, width, height });
    }
    const rows = g5Marking(disk, 'Segments', 'navigation-bar').annotation!.values![
      'items'
    ] as readonly { label: string }[];
    expect(rows.map((r) => r.label)).toEqual(['A', 'BBBBBBBB', 'CC']);
    await closeWindows(page, ['table']);
    // The screen: colored bars in Grid, blue ones in Adaptive, three strips in Weights, three cyan segments.
    const grid = await g5Frame(page, 'Card', 160);
    for (const [u, v, hex] of [G5_GRID[0]!, G5_GRID[4]!, G5_GRID[6]!, G5_GRID[9]!])
      probe(grid.img, grid.m, u, v, hex);
    const adaptive = await g5Frame(page, 'Box', 400);
    probe(adaptive.img, adaptive.m, 64, 10, '#1565C0');
    probe(adaptive.img, adaptive.m, 340, 10, '#1565C0');
    const weights = await g5Frame(page, 'LazyColumn', 200);
    for (const [u, v, hex] of [G5_WEIGHTS[0]!, G5_WEIGHTS[3]!, G5_WEIGHTS[6]!])
      probe(weights.img, weights.m, u, v, hex);
    const segments = await g5Frame(page, 'Navigation bar', 300);
    g5Segments(segments.img, segments.m);
    expect(await settled(page, G5_GRADE)).toBe(raw);
    gradeDisk = raw;
  });

  test('R25.114 — the same in the app (CF13)', async () => {
    const sets: [string, number, readonly [number, number, string][]][] = [
      ['Card', 160, G5_GRID],
      ['Box', 400, G5_ADAPTIVE],
      ['LazyColumn', 200, G5_WEIGHTS],
    ];
    for (const [name, width, points] of sets) {
      const { m, img } = await g5Frame(page, name, width);
      expect(m.s, `${name} scale`).toBeGreaterThan(1);
      for (const [u, v, hex] of points) probe(img, m, u, v, hex);
    }
    const { m, img } = await g5Frame(page, 'Navigation bar', 300);
    g5Segments(img, m);
    expect(await settled(page, G5_GRADE)).toBe(gradeDisk);
  });
});

test.describe('fiel-intr: intrinsic sizes', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });
  let page: Page;
  let root: string;
  let intrDisk = '';

  test.beforeAll(async ({ browser, baseURL }) => {
    root = makeR25Root();
    page = await newPage(browser, baseURL);
  });

  test.afterAll(async () => {
    await page.context().close();
    removeR25Root(root);
  });

  test('R25.118 — project, library and intrinsic containers in the app', async () => {
    const zip = await zipOf(buildR25Library(root, 'm3-intr'));
    await openProject(
      page,
      G5_INTR,
      { name: 'm3-intr.zip', zip },
      { name: 'Card', width: 300, height: 80, background: '#FFFFFF' },
      async (line) => {
        await expect(line).toHaveText(NO_OWN_WARNING);
      },
    );
    await addFromPalette(page, 'Card', 'Card', 0, 0, M3);
    await newContainer(page, {
      name: 'Box',
      width: 340,
      height: 70,
      background: '#FFFFFF',
    });
    await addFromPalette(page, 'Box', 'Box', 0, 0, M3);
    await newContainer(page, {
      name: 'Column',
      width: 400,
      height: 100,
      background: '#FFFFFF',
    });
    await addFromPalette(page, 'Column', 'LazyColumn', 10, 10, M3);
    const raw = await settled(page, G5_INTR);
    const disk = g5Parse(raw);
    expect(disk.schemaVersion).toBe(SCHEMA_VERSION);
    expect(disk.markings).toHaveLength(3);
    const card = g5Marking(disk, 'Card', 'card');
    const box = g5Marking(disk, 'Box', 'box');
    const column = g5Marking(disk, 'Column', 'lazy-column');
    for (const entry of [card, box, column]) expect(entry.annotation).toBeDefined();
    expect(card.rect).toEqual({ x: 0, y: 0, width: 300, height: 80 });
    expect(box.rect).toEqual({ x: 0, y: 0, width: 340, height: 70 });
    // The LazyColumn is born at the measured size and stays there: Width ≈ 134, Height 32 (±1). The width
    // follows the system font (the script's ±3 holds with its font; CI's font gives 4 off), so ±6 here.
    expect(column.rect.x).toBe(10);
    expect(column.rect.y).toBe(10);
    expect(Math.abs(column.rect.width - 134)).toBeLessThanOrEqual(6);
    expect(Math.abs(column.rect.height - 32)).toBeLessThanOrEqual(1);
    await selectRow(page, 'LazyColumn');
    await expectSize(page, column.rect.width, column.rect.height);
    // The screen: a narrow three-line cyan frame and a one-line orange one; three bars; the cyan LazyColumn.
    const cardFrame = await g5Frame(page, 'Card', 300);
    const cardShot = g5Within(cardFrame.img, cardFrame.m, 300, 80);
    const cyan = unid(cardShot.img, cardShot.m, '#4FC3F7', { fuzz: 8 });
    const orange = unid(cardShot.img, cardShot.m, '#FFB74D', { fuzz: 8 });
    expect(cyan.H, 'cyan frame wraps into three lines').toBeGreaterThan(2.5 * orange.H);
    const boxFrame = await g5Frame(page, 'Box', 340);
    const boxShot = g5Within(boxFrame.img, boxFrame.m, 340, 70);
    for (const [hex, u] of [
      ['#B3261E', 5],
      ['#1565C0', 115],
      ['#1B5E20', 225],
    ] as const)
      probe(boxShot.img, boxShot.m, u, 10, hex);
    const columnFrame = await g5Frame(page, 'LazyColumn', column.rect.width);
    const columnShot = g5Within(columnFrame.img, columnFrame.m, column.rect.width, 32);
    expect(unid(columnShot.img, columnShot.m, '#4FC3F7', { fuzz: 8 }).H).toBeGreaterThan(
      20,
    );
    expect(await settled(page, G5_INTR)).toBe(raw);
    intrDisk = raw;
  });

  test('R25.120 — the same in the app (CF14)', async () => {
    const cardFrame = await g5Frame(page, 'Card', 300);
    const c = g5Within(cardFrame.img, cardFrame.m, 300, 80);
    const area = { fuzz: 8 };
    const cyan = caixa(c.img, c.m, '#4FC3F7', area);
    const orange = caixa(c.img, c.m, '#FFB74D', area);
    const s = c.m.s;
    expect(Math.abs(cyan.ink.width - orange.ink.width)).toBeLessThanOrEqual(2 * s);
    expect(Math.abs(cyan.ink.height - 3 * orange.ink.height)).toBeLessThanOrEqual(
      2 * s * 3,
    );
    expect(Math.abs(cyan.u - 10)).toBeLessThanOrEqual(2);
    expect(Math.abs(orange.u - (cyan.u + cyan.ink.width / s + 10))).toBeLessThanOrEqual(
      2,
    );
    const boxFrame = await g5Frame(page, 'Box', 340);
    const b = g5Within(boxFrame.img, boxFrame.m, 340, 70);
    const bars = ['#B3261E', '#1565C0', '#1B5E20'].map((hex) =>
      caixa(b.img, b.m, hex, {}),
    );
    const sb = b.m.s;
    for (const [bar, x] of [
      [bars[0]!, 0],
      [bars[1]!, 110],
      [bars[2]!, 220],
    ] as const) {
      expect(Math.abs(bar.u - x), `bar at ${x}`).toBeLessThanOrEqual(2);
      expect(Math.abs(bar.v - bars[0]!.v)).toBeLessThanOrEqual(2);
      expect(Math.abs(bar.ink.width / sb - 100)).toBeLessThanOrEqual(2);
    }
    // The lane: 320 wide (the bars and the two gaps of 10).
    const lane = (bars[2]!.ink.x + bars[2]!.ink.width - bars[0]!.ink.x) / sb;
    expect(Math.abs(lane - 320)).toBeLessThanOrEqual(2);
    probe(b.img, b.m, 105, 10, '#ECEFF1');
    probe(b.img, b.m, 215, 10, '#ECEFF1');
    expect(await settled(page, G5_INTR)).toBe(intrDisk);
  });
});
// AT7-END g5

// AT7-BEGIN g6
// R25.123 to R25.135 (stage #4525, phase AT7, group g6): the E2E steps of VL1 (`m3-let`), the test tooltip
// (`m3-ancora`) and the `fill` label in a `hug` frame (`m3-hug`, `m3-hug2`).
import { readFileSync as g6ReadFileSync } from 'node:fs';
import { join as g6Join } from 'node:path';
import {
  addBackgroundContainer as g6AddBackgroundContainer,
  addComponentMarking as g6AddComponentMarking,
  applySpecialization as g6ApplySpecialization,
  approximateMeasurer as g6ApproximateMeasurer,
  createMarking as g6CreateMarking,
  loadSpecComponents as g6LoadSpecComponents,
  parseSpec as g6ParseSpec,
  serialize as g6Serialize,
  specFiles as g6SpecFiles,
  type ComponentCatalog as G6ComponentCatalog,
} from '../../src/model';
import { projectWithLayer as g6ProjectWithLayer } from '../support/projectWithLayer';
import { openFolderProject as g6OpenFolderProject } from './projectFolder';
import { SCHEMA_VERSION } from '../../src/model/types';

/** The nine probes of R25.124, in card units: (u, v, color). */
const G6_LET_PROBES: readonly (readonly [number, number, string])[] = [
  [30, 30, '#D32F2F'],
  [60, 30, '#D32F2F'],
  [90, 30, '#1976D2'],
  [120, 30, '#1976D2'],
  [45, 30, '#FFFFFF'],
  [200, 40, '#2E7D32'],
  [260, 40, '#FF9800'],
  [100, 105, '#6A1B9A'],
  [160, 105, '#FFFFFF'],
];

/** Frames `name` (Tree closed, `Shift+2`), zooms until its box is wider than `minWidth`, reads the box and crops. */
async function g6Shot(
  page: Page,
  name: string,
  minWidth: number,
  width: number,
): Promise<{ img: DecodedImage; m: Measure }> {
  await selectRow(page, name);
  await closeWindows(page, ['tree']);
  await frameSelection(page);
  await zoomKeysTo(page, minWidth);
  const box = await selectionBox(page);
  const host = (await page.locator('.canvas-host').boundingBox())!;
  const img = await crop(page);
  const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, width);
  return { img, m };
}

const G6_LET = 'fiel-let';

test.describe('fiel-let: the card with variables (VL1)', () => {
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

  test('R25.123 — the card with variables in the app (VL1)', async () => {
    test.setTimeout(120_000);
    const zip = await zipOf(buildR25Library(root, 'm3-let'));
    await openProject(
      page,
      G6_LET,
      { name: 'm3-let.zip', zip },
      { name: 'Screens', width: 340, height: 160, background: '#FFFFFF' },
      async (line) => {
        await expect(line).toHaveText(NO_OWN_WARNING);
      },
    );
    await addFromPalette(page, 'Screens', 'Card', 20, 20, M3);
    await expectSize(page, 300, 120);
    const raw = await settled(page, G6_LET);
    // Screen: four squares (two red, two blue), the green and orange rectangles, the half-width bar
    const { img, m } = await g6Shot(page, 'Card', 600, 300);
    for (const [u, v, hex] of G6_LET_PROBES) probe(img, m, u, v, hex);
    // Disk
    const disk = parse(raw);
    expect(disk.markings).toHaveLength(1);
    expect(disk.markings[0]!.rect).toEqual({ x: 20, y: 20, width: 300, height: 120 });
    expect(disk.annotations.filter((a) => a.type?.typeId === 'card')).toHaveLength(1);
    expect(grepCount(raw, /\$var|"let"/), 'mapping.json stores no variable').toBe(0);
    expect(await settled(page, G6_LET)).toBe(raw);
    previousDisk = raw;
  });

  test('R25.125 — the same in the app (VL1)', async () => {
    // The card (more than 600 px on screen) with the Card selected: the box first, then the crop.
    await openWindow(page, 'tree');
    const { img, m } = await g6Shot(page, 'Card', 600, 300);
    expect(m.s * 300, 'the card is more than 600 px on screen').toBeGreaterThan(600);
    for (const [u, v, hex] of G6_LET_PROBES) probe(img, m, u, v, hex);
    expect(await settled(page, G6_LET), 'mapping.json does not change').toBe(
      previousDisk,
    );
  });
});

// R25.129: the project R25.127 leaves (the Target and the four tooltips), seeded through the model.

const G6_ANCORA = 'fiel-ancora';

/** The folder files of the project R25.127 leaves on disk: `Target` and the four anchored `Card`s. */
function g6AncoraFiles(library: string): Map<string, string | Uint8Array> {
  const parsed = g6ParseSpec(
    JSON.parse(g6ReadFileSync(g6Join(library, 'material3-compose.spec.json'), 'utf8')),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const spec = parsed.spec;
  const texts = libraryFiles(library);
  const text = (path: string): string | undefined => {
    const bytes = texts.get(path.replace('specs/material3-compose/', ''));
    return bytes === undefined ? undefined : Buffer.from(bytes).toString('utf8');
  };
  let p = g6ProjectWithLayer({
    name: 'Faithful anchor',
    now: '2026-11-13T12:00:00.000Z',
    firstLayer: { id: 'L1', name: 'Components', color: '#1e88e5' },
  });
  let n = 0;
  p = g6ApplySpecialization(p, spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'material3-compose.spec.json',
  });
  p = g6AddBackgroundContainer(p, {
    id: 'B1',
    name: 'Screen',
    width: 400,
    height: 300,
    background: '#FFFFFF',
    center: { x: 200, y: 150 },
  });
  p = g6CreateMarking(p, {
    id: 'T1',
    containerId: 'B1',
    name: 'Target',
    rect: { x: 180, y: 130, width: 40, height: 40 },
  });
  const catalog: G6ComponentCatalog = new Map([
    [
      spec.id,
      g6LoadSpecComponents(
        spec,
        `specs/${spec.id}/${spec.id}.spec.json`,
        spec.version,
        text,
      ),
    ],
  ]);
  const cards = [
    ['Top', 'top', 160, 82],
    ['Bottom', 'bottom', 160, 178],
    ['Left', 'start', 92, 130],
    ['Right', 'end', 228, 130],
  ] as const;
  for (const [i, [name, side, x, y]] of cards.entries())
    p = g6AddComponentMarking(
      p,
      catalog,
      {
        markingId: `C${i}`,
        annotationId: `A${i}`,
        containerId: 'B1',
        parentId: null,
        specId: spec.id,
        typeId: 'card',
        rect: { x, y, width: 80, height: 40 },
        anchor: { to: 'T1', side },
        name,
      },
      g6ApproximateMeasurer,
    );
  const files = new Map<string, string | Uint8Array>([['mapping.json', g6Serialize(p)]]);
  for (const [path, bytes] of texts) files.set(`specs/material3-compose/${path}`, bytes);
  for (const [path, content] of g6SpecFiles(p)) files.set(path, content);
  return files;
}

test.describe('fiel-ancora: the test tooltip in the app (R3)', () => {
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

  test('R25.129 — the arrow on the four sides, in the app', async () => {
    test.setTimeout(120_000);
    await g6OpenFolderProject(page, {
      folder: G6_ANCORA,
      files: g6AncoraFiles(buildR25Library(root, 'm3-ancora')),
    });
    await enterEdit(page);
    const before = await settled(page, G6_ANCORA);
    expect(parse(before).markings).toHaveLength(5);
    const { img, m } = await g6Shot(page, 'Screen', 400, 400);
    // each side's arrow, under the Target's center or beside its middle
    probe(img, m, 200, 118, '#E65100');
    probe(img, m, 200, 182, '#E65100');
    probe(img, m, 168, 150, '#E65100');
    probe(img, m, 232, 150, '#E65100');
    // the bodies
    probe(img, m, 170, 100, '#1565C0');
    probe(img, m, 200, 200, '#1565C0');
    probe(img, m, 110, 150, '#1565C0');
    probe(img, m, 270, 150, '#1565C0');
    expect(await settled(page, G6_ANCORA), 'mapping.json does not change').toBe(before);
  });
});
// R25.132, R25.132a and R25.135 (the app part): a `fill` label in a `hug` frame.

const G6_HUG = 'fiel-hug';
const G6_LONG = 'a'.repeat(40);

interface G6Named extends DiskMarking {
  readonly name: string | null;
}

/** The disk's markings, named. */
const g6Markings = (raw: string): readonly G6Named[] =>
  (JSON.parse(raw) as { markings: G6Named[] }).markings;

/** Types `value` in the Details field `label` and commits with Enter. */
async function g6TypeField(page: Page, label: string, value: string): Promise<void> {
  const field = page.getByRole('textbox', { name: label, exact: true });
  await field.fill(value);
  await field.press('Enter');
  await expect(field).toHaveValue(value);
}

/** Details' read-only **Width** and **Height**: asserts they are disabled and returns them. */
async function g6ReadSize(page: Page): Promise<{ width: number; height: number }> {
  await openMarkingSection(page);
  const read = async (label: string): Promise<number> => {
    const field = page.getByRole('spinbutton', { name: label, exact: true });
    await expect(field).toBeDisabled();
    return Number(await field.inputValue());
  };
  return { width: await read('Width'), height: await read('Height') };
}

/** The right edge, in container units, of the dark ink (the label) of the chip row at `y0`, in `[from, to]`. */
function g6InkRight(
  img: DecodedImage,
  m: Measure,
  y0: number,
  from: number,
  to: number,
): number {
  let right = -Infinity;
  const [xa, ya] = at(m, from, y0 + 8);
  const [xb, yb] = at(m, to, y0 + 32);
  for (let y = ya; y < yb; y++)
    for (let x = xa; x < xb; x++) {
      const i = (y * img.width + x) * 4;
      const gray =
        0.2126 * img.data[i]! + 0.7152 * img.data[i + 1]! + 0.0722 * img.data[i + 2]!;
      if (gray < 0.45 * 255) right = Math.max(right, (x - m.X0) / m.s);
    }
  return right;
}

test.describe('fiel-hug: a fill label in a hug frame (HC5)', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });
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

  test('R25.132 — three chips in the app: the width follows the label', async () => {
    const zip = await zipOf(buildR25Library(root, 'm3-hug'));
    await openProject(
      page,
      G6_HUG,
      { name: 'm3-hug.zip', zip },
      { name: 'Hug', width: 400, height: 200, background: '#FFFFFF' },
      async (line) => {
        await expect(line).toHaveText(/0 error\(s\)/);
      },
    );
    const chips = [
      ['Short', 'Ok', 96],
      ['Medium', 'Settings', 108],
      ['Long', G6_LONG, 136],
    ] as const;
    for (const [i, [name, label, expected]] of chips.entries()) {
      await addFromPalette(page, 'Hug', 'Chip', 20, 10 + 50 * i, M3);
      await g6TypeField(page, 'label', label);
      const afterLabel = await settled(page, G6_HUG);
      const rect = g6Markings(afterLabel)[i]!.rect;
      // the width follows the label by itself, in the same save
      expect(rect.height).toBe(40);
      expect([rect.x, rect.y]).toEqual([20, 10 + 50 * i]);
      if (name === 'Medium')
        expect(Math.abs(rect.width - expected)).toBeLessThanOrEqual(3);
      else expect(rect.width).toBe(expected);
      // Details' Width and Height are read-only and show the same numbers
      expect(await g6ReadSize(page)).toEqual({ width: rect.width, height: 40 });
      await g6TypeField(page, 'Name', name);
      await settled(page, G6_HUG);
    }
    const raw = await settled(page, G6_HUG);
    const markings = g6Markings(raw);
    expect(markings.map((m) => m.name)).toEqual(['Short', 'Medium', 'Long']);
    // Screen: three lilac-icon chips on #EEEEEE, one above the other; Long has its label cut
    await selectRow(page, 'Hug');
    await closeWindows(page, ['tree']);
    await frameSelection(page);
    await zoomKeysTo(page, 700);
    const box = await selectionBox(page);
    const host = (await page.locator('.canvas-host').boundingBox())!;
    const img = await crop(page);
    const m = medirsel({ x: box.x - host.x, y: box.y - host.y, w: box.w }, 400);
    for (const [i, marking] of markings.entries()) {
      const y0 = 10 + 50 * i;
      probe(img, m, 22 + 2, y0 + 2, '#EEEEEE');
      probe(img, m, 20 + marking.rect.width - 3, y0 + 2, '#EEEEEE');
      probe(img, m, 44, y0 + 20, '#6750A4');
      probe(img, m, 20 + marking.rect.width + 4, y0 + 20, '#FFFFFF');
    }
    // the Long label is cut before the right padding (12): its ink stops inside the slot
    const right = g6InkRight(img, m, 110, 64, 20 + markings[2]!.rect.width);
    expect(right, 'the Long label has ink').toBeGreaterThan(100);
    expect(right, 'cut before the right padding').toBeLessThanOrEqual(
      20 + markings[2]!.rect.width - 12 + 1,
    );
    // Disk
    const disk = parse(raw);
    expect(disk.schemaVersion).toBe(SCHEMA_VERSION);
    const chip = JSON.parse(
      await readFolderText(page, G6_HUG, 'specs/material3-compose/components/chip.json'),
    ) as { formatVersion: number; template: { children: { width?: unknown }[] } };
    expect(chip.formatVersion).toBe(4);
    expect(chip.template.children.some((c) => c.width === 'fill')).toBe(true);
    const typed = disk.annotations.filter((a) => a.type?.typeId === 'chip');
    expect(typed.map((a) => a.values?.['label'])).toEqual(['Ok', 'Settings', G6_LONG]);
  });

  test('R25.132a — undo of the width (the fiel-hug project of R25.132)', async () => {
    await openWindow(page, 'tree');
    await selectRow(page, 'Long');
    const widthOf = async (): Promise<{ width: number; label: unknown }> => {
      const raw = await settled(page, G6_HUG);
      const disk = parse(raw);
      const marking = g6Markings(raw).find((m) => m.name === 'Long')!;
      const annotation = disk.annotations.find((a) => a.markingId === marking.id)!;
      return { width: marking.rect.width, label: annotation.values?.['label'] };
    };
    const focusOut = async (): Promise<void> => {
      await page.getByRole('heading', { name: 'Details' }).first().click();
    };
    await g6TypeField(page, 'label', 'Ok');
    expect(await widthOf()).toEqual({ width: 96, label: 'Ok' });
    await focusOut();
    await page.keyboard.press('Control+z');
    expect(await widthOf(), 'one entry: the label and the width together').toEqual({
      width: 136,
      label: G6_LONG,
    });
    await page.keyboard.press('Control+Shift+z');
    expect(await widthOf()).toEqual({ width: 96, label: 'Ok' });
    await page.keyboard.press('Control+z');
    expect(await widthOf(), 'Long ends as in R25.132').toEqual({
      width: 136,
      label: G6_LONG,
    });
  });
});

const G6_HUG2 = 'fiel-hug2';

test.describe('fiel-hug2: two fill labels side by side (the app)', () => {
  test.describe.configure({ mode: 'serial', timeout: 120_000 });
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

  test('R25.135 — two fill labels: the width in the app (the two case)', async () => {
    const zip = await zipOf(buildR25Library(root, 'm3-hug2'));
    await openProject(
      page,
      G6_HUG2,
      { name: 'm3-hug2.zip', zip },
      { name: 'Two', width: 400, height: 200, background: '#FFFFFF' },
    );
    const pairs = [
      ['Ok', 'Ok', 98],
      ['Open', 'Edit', 130],
      ['Settings', 'Ok', 136],
    ] as const;
    for (const [i, [label, second, expected]] of pairs.entries()) {
      await addFromPalette(page, 'Two', 'Chip', 20, 10 + 50 * i, M3);
      await g6TypeField(page, 'label', label);
      await g6TypeField(page, 'leadingIconContentDescription', second);
      const raw = await settled(page, G6_HUG2);
      const rect = g6Markings(raw)[i]!.rect;
      expect(rect.height).toBe(40);
      expect(
        Math.abs(rect.width - expected),
        `chip ${i} width ${rect.width}`,
      ).toBeLessThanOrEqual(3);
      if (expected === 136) expect(rect.width).toBe(136); // the cap does not move
      expect(rect.width).toBeGreaterThanOrEqual(96); // nor the minimum
    }
    const raw = await settled(page, G6_HUG2);
    const disk = parse(raw);
    expect(disk.markings).toHaveLength(3);
    expect(raw, 'no drawing on disk').not.toContain('"fill": "#EEEEEE"');
  });
});
// AT7-END g6
