import type { Page } from '@playwright/test';

// The canvas pixel probe (stage #4525, decision 14): crops the canvas, decodes the PNG in a blank
// page and reads colors at the script's coordinates, so a spec checks what the manual script's
// `sonda`, `medir`, `tinta` and `unid` read with ImageMagick. Coordinates follow the script's:
// pixels of the crop, origin at its top-left corner.

/** A decoded crop: its size and the RGBA bytes (`data[(y * width + x) * 4]` is the red channel). */
export interface DecodedImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** A color as `[red, green, blue]`, 0 to 255. */
export type Rgb = readonly [number, number, number];

/** The selection box in page pixels: position and size. */
export interface SelectionBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A rectangle in the pixels of a crop. */
export interface InkBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The default per-channel tolerance of `expectHex` (the script's own). */
export const DEFAULT_TOLERANCE = 16;

/** Selects through the Tree (without touching the canvas) the marking whose type/name shows in the row. */
export async function selectInTree(page: Page, name: string): Promise<void> {
  const rows = page.locator('.tree-row');
  // The Tree opens once (through the window strip button: the shortcut is ignored with focus in a field).
  if ((await rows.count()) === 0)
    await page.getByRole('button', { name: 'Marking tree', exact: true }).click();
  await rows.filter({ hasText: name }).first().click();
}

/** Zooms to the selection (`Shift+2`), the framing every crop of the script starts from. */
export async function frameSelection(page: Page): Promise<void> {
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(400);
  // Fit selection leaves the minimap strip free (fix CL1, 1.4), so the box sits above the center; the
  // script's keyboard zoom works around the center, so pan the box back to it first.
  const host = page.locator('.canvas-host');
  for (let i = 0; i < 3; i++) {
    const b = await selectionBox(page);
    const hostBox = await host.boundingBox();
    if (!hostBox) return;
    const dy = b.y + b.h / 2 - (hostBox.y + hostBox.height / 2);
    if (Math.abs(dy) < 1) return;
    await page.mouse.move(hostBox.x + 5, hostBox.y + 5);
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(120);
  }
}

/** The selection box in page pixels (position and size), from `data-selection-box`. */
export async function selectionBox(page: Page): Promise<SelectionBox> {
  const host = page.locator('.canvas-host');
  const text = await host.getAttribute('data-selection-box');
  const hostBox = await host.boundingBox();
  if (!text || !hostBox) throw new Error('no selection box');
  const [x, y, w, h] = text.match(/-?\d+(\.\d+)?/g)!.map(Number) as [
    number,
    number,
    number,
    number,
  ];
  return { x: hostBox.x + x, y: hostBox.y + y, w, h };
}

/** Zoom with Ctrl+wheel over the center of the selection box, until its width exceeds `minWidth`. */
export async function zoomSelectionTo(page: Page, minWidth: number): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const b = await selectionBox(page);
    if (b.w > minWidth) return;
    await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    await page.waitForTimeout(60);
  }
  throw new Error(`the zoom did not exceed ${minWidth} px`);
}

/**
 * A PNG crop of the canvas. With `deselect` (the default) the selection is cleared first, so its
 * outline is not in the crop; the crop is the whole `.canvas-host`.
 */
export async function selectionShot(
  page: Page,
  options: { readonly deselect?: boolean } = {},
): Promise<Buffer> {
  if (options.deselect ?? true) {
    await page.locator('main[data-canvas-area]').focus();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }
  const host = await page.locator('.canvas-host').boundingBox();
  if (!host) throw new Error('no canvas host');
  return page.screenshot({ clip: host });
}

/** Decodes a PNG in the canvas of a blank page (no new dependency); the page is closed after. */
export async function decodePng(page: Page, png: Buffer): Promise<DecodedImage> {
  const reader = await page.context().newPage();
  try {
    await reader.setContent('<body></body>');
    const decoded = await reader.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, image.width, image.height).data;
      // The RGBA bytes travel as base64 (a plain array of millions of numbers takes seconds to serialize).
      let binary = '';
      for (let i = 0; i < data.length; i += 0x8000)
        binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
      return { width: image.width, height: image.height, base64: btoa(binary) };
    }, png.toString('base64'));
    return {
      width: decoded.width,
      height: decoded.height,
      data: Uint8ClampedArray.from(Buffer.from(decoded.base64, 'base64')),
    };
  } finally {
    await reader.close();
  }
}

/** The color at (`x`, `y`) of `image` as `#RRGGBB`. */
export function hexAt(image: DecodedImage, x: number, y: number): string {
  // Round first: the bounds are those of the pixel that is read, not of the fractional coordinate.
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= image.width || py >= image.height)
    throw new Error(`(${x}, ${y}) is outside the ${image.width} x ${image.height} crop`);
  const i = (py * image.width + px) * 4;
  const hex = (v: number) => v.toString(16).padStart(2, '0');
  return `#${hex(image.data[i]!)}${hex(image.data[i + 1]!)}${hex(image.data[i + 2]!)}`.toUpperCase();
}

/** `#RRGGBB` (or `RRGGBB`) to `[r, g, b]`. */
export function parseHex(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not a #RRGGBB color: ${hex}`);
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The tolerance, per channel, of an ImageMagick `-fuzz N%`: `round(N × 2.55)`. */
export function fuzzTolerance(percent: number): number {
  return Math.round(percent * 2.55);
}

/** True when the color at (`x`, `y`) is within `tolerance` of `hex` in every channel. */
export function isHexAt(
  image: DecodedImage,
  x: number,
  y: number,
  hex: string,
  tolerance = DEFAULT_TOLERANCE,
): boolean {
  const want = parseHex(hex);
  const got = parseHex(hexAt(image, x, y));
  return want.every((v, k) => Math.abs(v - got[k]!) <= tolerance);
}

/** Asserts the color at (`x`, `y`) is `hex` within `tolerance` per channel (the script's, 16 by default). */
export function expectHex(
  image: DecodedImage,
  x: number,
  y: number,
  hex: string,
  tolerance = DEFAULT_TOLERANCE,
): void {
  if (!isHexAt(image, x, y, hex, tolerance))
    throw new Error(
      `expected ${hex.toUpperCase()} (±${tolerance}) at (${x}, ${y}), got ${hexAt(image, x, y)}`,
    );
}

/**
 * The bounding box of the pixels within `tolerance` of `hex` (the script's `tinta` and `caixa`),
 * or `null` when there is none.
 */
export function inkBox(
  image: DecodedImage,
  hex: string,
  tolerance = DEFAULT_TOLERANCE,
): InkBox | null {
  const want = parseHex(hex);
  let x0 = image.width;
  let y0 = image.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      if (want.every((v, k) => Math.abs(image.data[i + k]! - v) <= tolerance)) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** How many pixels of `image` have exactly each of `colors` (`[r, g, b]`), in order. */
export function countColors(image: DecodedImage, colors: readonly Rgb[]): number[] {
  const counts = colors.map(() => 0);
  for (let i = 0; i < image.data.length; i += 4)
    colors.forEach((c, k) => {
      if (
        image.data[i] === c[0] &&
        image.data[i + 1] === c[1] &&
        image.data[i + 2] === c[2]
      )
        counts[k]!++;
    });
  return counts;
}
