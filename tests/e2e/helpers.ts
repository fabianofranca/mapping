import { expect, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import { solidPng } from './png';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** What the tests read from the exported `mapping.json`. */
export interface MappingJson {
  readonly schemaVersion: number;
  readonly specializations: readonly { readonly id: string; readonly version: number }[];
  readonly layers: readonly {
    readonly id: string;
    readonly name: string;
    readonly spec: { readonly specId: string } | null;
  }[];
  readonly containers: readonly {
    readonly id: string;
    readonly file: string | null;
    readonly width: number;
    readonly height: number;
    readonly locked: boolean;
    /** Image pixels per component unit (v19); absent means 1. */
    readonly density?: number;
    /** The canvas marking that contains the container (v13); `null` = none. */
    readonly parentId: string | null;
    readonly placement: {
      readonly x: number;
      readonly y: number;
      readonly scale: number;
    };
  }[];
  readonly markings: readonly {
    readonly id: string;
    /** `null` = canvas marking (v13): `rect` in canvas units. */
    readonly containerId: string | null;
    /** What contains the marking in the same space (derived from the geometry by the app); `null` = nothing. */
    readonly parentId: string | null;
    readonly floating: boolean;
    readonly name: string;
    readonly rect: Rect;
    readonly locked: boolean;
  }[];
  readonly annotations: readonly {
    readonly id: string;
    readonly markingId: string;
    readonly layerId: string;
    readonly name: string | null;
    readonly type: { readonly specId: string; readonly typeId: string } | null;
    readonly values: Record<string, unknown> | null;
    readonly entries: readonly {
      readonly id: string;
      readonly key: string;
      readonly value: string;
    }[];
  }[];
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Opens the app and creates a local project (stored in the test browser's IndexedDB). */
export async function createProject(page: Page, name: string, url = '/'): Promise<void> {
  await page.goto(url);
  await page.getByRole('button', { name: /New project/ }).click();
  await page.getByRole('textbox').fill(name);
  await page.getByRole('button', { name: 'Create' }).click();
  // The open editor is recognized by the canvas.
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
}

/**
 * Chooses **Edit** in the main bar when it is not pressed: a project opens in View (stage #3181),
 * and a spec that draws, moves, resizes, deletes or adds images, containers or components calls
 * this after the opening. A no-op when the editor is already in Edit.
 */
export async function enterEdit(page: Page): Promise<void> {
  const edit = page.getByRole('button', { name: /^(Edit|Editar)$/ });
  if ((await edit.getAttribute('aria-pressed')) === 'true') return;
  await edit.click();
  await expect(edit).toHaveAttribute('aria-pressed', 'true');
}

/** Adds a solid image (generated on the fly) through the editor's file picker. */
export async function addImage(page: Page, width = 400, height = 800): Promise<void> {
  await enterEdit(page);
  // The canvas publishes on the container what it has already drawn: fits and ready images.
  const host = page.locator('.canvas-host');
  const drawn = async () => ({
    fits: Number((await host.getAttribute('data-fits')) ?? 0),
    images: Number((await host.getAttribute('data-images')) ?? 0),
  });
  const before = await drawn();
  await page.locator('input[type=file][accept="image/*"][multiple]').setInputFiles({
    // pt-BR kept: shared fixture data (file name 'tela.png') asserted by tests/e2e specs outside this batch
    name: 'tela.png',
    mimeType: 'image/png',
    buffer: solidPng(width, height),
  });
  await expect(page.getByText('images/tela.webp').first()).toBeVisible();
  // Waits for the frame with the new image drawn and fitted.
  await expect
    .poll(async () => {
      const now = await drawn();
      return now.fits > before.fits && now.images > before.images;
    })
    .toBe(true);
}

export async function canvasBox(page: Page): Promise<Rect> {
  const box = await page.getByRole('main', { name: 'Project canvas' }).boundingBox();
  if (!box) throw new Error('canvas has no size');
  return box;
}

/** A point inside the image, at height `fy` (0 to 1) of the canvas. */
export async function canvasPoint(page: Page, fy = 1 / 3): Promise<Point> {
  const box = await canvasBox(page);
  return { x: box.x + box.width / 2, y: box.y + box.height * fy };
}

/** Drags the mouse from `from` to `to`, in a few steps. */
export async function drag(page: Page, from: Point, to: Point): Promise<void> {
  const steps = 8;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(
      from.x + ((to.x - from.x) * i) / steps,
      from.y + ((to.y - from.y) * i) / steps,
    );
  }
  await page.mouse.up();
}

export async function setMode(page: Page, mode: 'Draw' | 'Navigate'): Promise<void> {
  await enterEdit(page);
  await page.getByRole('button', { name: mode, exact: true }).click();
}

/** Draws a marking of `width` × `height` screen px centered on `center`. */
export async function drawMarking(
  page: Page,
  center: Point,
  size = { width: 120, height: 80 },
): Promise<void> {
  await setMode(page, 'Draw');
  await drag(
    page,
    { x: center.x - size.width / 2, y: center.y - size.height / 2 },
    { x: center.x + size.width / 2, y: center.y + size.height / 2 },
  );
  await setMode(page, 'Navigate');
}

/** Position and size of the selected marking, read from the panel (image pixels). */
export async function selectedRect(page: Page): Promise<Rect> {
  const read = async (label: string) =>
    Number(await page.getByLabel(label, { exact: true }).inputValue());
  const rect = {
    x: await read('X'),
    y: await read('Y'),
    width: await read('Width'),
    height: await read('Height'),
  };
  return rect;
}

/** Triggers a project action on the main bar (R4). */
export async function projectAction(page: Page, name: string): Promise<void> {
  await page.locator('.main-bar').getByRole('button', { name, exact: true }).click();
}

/** Opens the Export dialog (the zip is already ready in it). */
export async function openExport(page: Page): Promise<void> {
  await projectAction(page, 'Export');
  // The zip of a project with a whole library takes more than the default 5 s on a loaded runner ("Building zip…").
  await expect(page.getByRole('button', { name: 'Download' })).toBeVisible({
    timeout: PACKAGE_CHECK_TIMEOUT,
  });
}

/**
 * Export → Download: returns the downloaded zip. Removes `showSaveFilePicker` (the test
 * Chromium has it) before opening the dialog, so the app uses the `<a download>`, which
 * Playwright captures; the picker path has its own tests in `flows.spec.ts`.
 */
export async function exportZip(page: Page): Promise<JSZip> {
  await page.evaluate(() => Reflect.set(window, 'showSaveFilePicker', undefined));
  await openExport(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  const path = await (await download).path();
  return JSZip.loadAsync(await readFile(path));
}

/** Export → Download: returns the content of the zip's `mapping.json` and its files. */
export async function exportMapping(
  page: Page,
): Promise<{ readonly mapping: MappingJson; readonly files: readonly string[] }> {
  const zip = await exportZip(page);
  const text = await zip.file('mapping.json')?.async('string');
  if (text === undefined) throw new Error('the zip has no mapping.json');
  return { mapping: JSON.parse(text) as MappingJson, files: Object.keys(zip.files) };
}

/** Specializations → Apply: picks the file and closes the dialog. */
export async function applySpecialization(page: Page, file: string): Promise<void> {
  await projectAction(page, 'Specializations');
  await page
    .locator('input[type=file][accept=".json,application/json"]')
    .setInputFiles(file);
  await expect(page.getByRole('status').filter({ hasText: 'applied' })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
}

/**
 * Budget for the package check (`validatePackageWithFormats`: the three levels of `validateLibrary`
 * plus the format plugins in the sandbox) of a large library such as `libraries/material3-compose`.
 * It takes about 3 s alone and about 5 s with 3 workers on a loaded CI runner, so Playwright's
 * default 5 s is not enough; the app shows "Checking the package…" meanwhile.
 */
export const PACKAGE_CHECK_TIMEOUT = 30_000;

const PACKAGE_COUNTS = /(\d+) error\(s\) and (\d+) warning\(s\)/;

/**
 * With the Specializations window open: picks the package zip and waits for the package window's
 * count line; returns that line's locator.
 */
export async function reviewPackageZip(
  page: Page,
  name: string,
  buffer: Buffer,
): Promise<Locator> {
  await page
    .locator('input[type=file][accept=".zip,application/zip"]')
    .setInputFiles({ name, mimeType: 'application/zip', buffer });
  const line = page.getByRole('dialog').getByText(PACKAGE_COUNTS);
  await expect(line).toBeVisible({ timeout: PACKAGE_CHECK_TIMEOUT });
  return line;
}

/** With the Specializations window open: reviews the package zip, applies it and closes the window. */
export async function applyPackageZip(
  page: Page,
  name: string,
  buffer: Buffer,
): Promise<void> {
  await reviewPackageZip(page, name, buffer);
  const confirm = page.getByRole('button', { name: 'Apply', exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'applied' })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
}

/** On the home screen: picks the library zip and waits for the standalone Library catalog. */
export async function openLibraryZip(
  page: Page,
  name: string,
  buffer: Buffer,
): Promise<Locator> {
  await page
    .locator('input[data-library-zip]')
    .setInputFiles({ name, mimeType: 'application/zip', buffer });
  const screen = page.getByRole('main', { name: 'Library catalog' });
  await expect(screen).toBeVisible({ timeout: PACKAGE_CHECK_TIMEOUT });
  return screen;
}

export interface Violation {
  readonly directive: string;
  readonly blocked: string;
}

/**
 * Records the `securitypolicyviolation` events of all documents on the page (including after
 * navigating or reloading). Playwright's init script is not subject to the CSP.
 */
export async function watchViolations(page: Page): Promise<() => readonly Violation[]> {
  const found: Violation[] = [];
  await page.exposeFunction('__reportCsp', (directive: string, blocked: string) => {
    found.push({ directive, blocked });
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      const report = (window as unknown as Record<string, unknown>).__reportCsp;
      if (typeof report === 'function') report(e.effectiveDirective, e.blockedURI);
    });
  });
  return () => found;
}

/**
 * Opens the Marking section of Details when it is collapsed: a materialized marking's starts collapsed, below
 * the annotations (stage #3180). An observation marking's is already open, so this does nothing there.
 */
export async function openMarkingSection(page: Page): Promise<void> {
  const collapsed = page
    .locator('.details-section-toggle[aria-expanded="false"]')
    .filter({ has: page.locator('.details-section-title', { hasText: /^Marking$/ }) });
  if ((await collapsed.count()) > 0) await collapsed.first().click();
}

/** The full example with the "Order again" button too narrow for its text, so Incomplete lists it. */
export async function exampleWithAnIncomplete(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await readFile('examples/full-example.zip'));
  const file = zip.file(/(^|\/)mapping\.json$/)[0]!;
  const project = (await file.async('string')).replace(
    '"fixedWidth": 128',
    '"fixedWidth": 60',
  );
  expect(project).toContain('"fixedWidth": 60');
  zip.file(file.name, project);
  return zip.generateAsync({ type: 'nodebuffer' });
}
