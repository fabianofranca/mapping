import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { drag, enterEdit, setMode, type Point } from './helpers';
import {
  filesFromZip,
  openFolderProject,
  readFolderMapping,
  readFolderText,
} from './projectFolder';

// Manual script R91 (docs/TESTING.md): export the drawn image of components and containers.
// The steps share state, so they run in order on one page over `W91/full`, a folder copy of
// `examples/full-example.zip` (its specs are already materialized in the zip).

const FOLDER = 'r91-full';
const SAVED = 'Image saved';
const toastSaved = () => page.getByText(SAVED, { exact: true }).first();

let page: Page;
let original: Map<string, Uint8Array>;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  page = await context.newPage();
  original = await filesFromZip('examples/full-example.zip');
  await openFolderProject(page, { folder: FOLDER, files: original });
  await enterEdit(page);
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible();
  await installSpy();
});

test.afterAll(async () => {
  await page.context().close();
});

/**
 * The "Save as" spy: records the name each save suggests and answers with an OPFS file (`__export-<n>.png`)
 * written by the real `createWritable`, so the bytes can be read back.
 */
async function installSpy(): Promise<void> {
  await page.evaluate(() => {
    const names: string[] = [];
    Reflect.set(window, '__saves', names);
    Reflect.set(
      window,
      'showSaveFilePicker',
      async (options?: { suggestedName?: string }) => {
        names.push(options?.suggestedName ?? '');
        const root = await navigator.storage.getDirectory();
        return root.getFileHandle(`__export-${names.length}.png`, { create: true });
      },
    );
  });
}

const saves = (): Promise<string[]> =>
  page.evaluate(() => [...(Reflect.get(window, '__saves') as string[])]);

interface Decoded {
  readonly width: number;
  readonly height: number;
  readonly pixels: ReadonlyMap<string, readonly number[]>;
  readonly signature: boolean;
}

const fileSize = (fileName: string): Promise<number> =>
  page.evaluate(async (file) => {
    const root = await navigator.storage.getDirectory();
    return (await (await root.getFileHandle(file)).getFile()).size;
  }, fileName);

/** Reads export `n` (1-based, in save order) from the OPFS: its size and the RGBA of the given points. */
async function decodeExport(
  n: number,
  points: readonly (readonly [number, number])[] = [],
): Promise<Decoded> {
  return decodeOpfsFile(`__export-${n}.png`, points);
}

/** Reads a PNG of the OPFS root: its size and the RGBA of the given points. */
async function decodeOpfsFile(
  fileName: string,
  points: readonly (readonly [number, number])[] = [],
): Promise<Decoded> {
  // The picker answers before the app has written and closed the file: wait for a decodable PNG.
  await expect
    .poll(async () => (await fileSize(fileName)) > 8, { message: `${fileName} written` })
    .toBe(true);
  const out = await page.evaluate(
    async ([name, pts]) => {
      const root = await navigator.storage.getDirectory();
      const file = await (await root.getFileHandle(name)).getFile();
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
        (b, i) => head[i] === b,
      );
      const bitmap = await createImageBitmap(file);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no 2d context');
      context.drawImage(bitmap, 0, 0);
      const pixels = pts.map(
        ([x, y]) =>
          [`${x},${y}`, Array.from(context.getImageData(x, y, 1, 1).data)] as const,
      );
      return { width: bitmap.width, height: bitmap.height, pixels, signature };
    },
    [fileName, points] as const,
  );
  return { ...out, pixels: new Map(out.pixels) };
}

const pixelOf = (d: Decoded, x: number, y: number): readonly number[] => {
  const p = d.pixels.get(`${x},${y}`);
  if (!p) throw new Error(`no pixel at ${x},${y}`);
  return p;
};

/** Puts bytes in the OPFS root (outside the project folder) so the page can decode them. */
async function stageFile(fileName: string, bytes: Uint8Array): Promise<void> {
  await page.evaluate(
    async ([name, base64]) => {
      const root = await navigator.storage.getDirectory();
      const writable = await (
        await root.getFileHandle(name, { create: true })
      ).createWritable();
      await writable.write(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
      await writable.close();
    },
    [fileName, Buffer.from(bytes).toString('base64')] as const,
  );
}

/** The SHA-256 of a binary file of the project folder, computed in the page. */
const folderFileSha = (path: string): Promise<string> =>
  page.evaluate(
    async ([folder, file]) => {
      const root = await navigator.storage.getDirectory();
      let dir = await root.getDirectoryHandle(folder);
      const parts = file.split('/');
      for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
      const blob = await (await dir.getFileHandle(parts[parts.length - 1]!)).getFile();
      const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      return Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, '0'),
      ).join('');
    },
    [FOLDER, path] as const,
  );

const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const mappingText = (): Promise<string> => readFolderText(page, FOLDER, 'mapping.json');

/** Opens the ⋯ of a Tree row. */
async function openRowMenu(name: string): Promise<void> {
  await revealRow(name);
  await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click();
}

const exportItem = () => page.getByRole('menuitem', { name: 'Export image…' });

/** Clicks the enabled item and waits for the toast, returning how many saves exist. */
async function runExport(): Promise<void> {
  const before = (await saves()).length;
  // A toast of an earlier export must be gone, so the one read below is this export's.
  await expect(toastSaved()).toBeHidden({ timeout: 15_000 });
  await expect(exportItem()).toBeEnabled();
  await exportItem().click();
  await expect.poll(async () => (await saves()).length).toBe(before + 1);
  await expect(toastSaved()).toBeVisible();
}

test('R91.1 — a container without a file exports its drawing', async () => {
  await openRowMenu('Settings');
  await expect(exportItem()).toBeEnabled();
  await expect(exportItem()).not.toHaveAttribute('title', /.+/);
  const before = sha(await mappingText());
  await exportItem().click();
  await expect(toastSaved()).toBeVisible();
  expect(await saves()).toEqual(['Settings.png']);
  const d = await decodeExport(1, [
    [180, 32],
    [340, 580],
  ]);
  expect(d.signature).toBe(true);
  expect([d.width, d.height]).toEqual([360, 800]);
  const background = pixelOf(d, 340, 580);
  expect(background[3]).toBe(255);
  expect(pixelOf(d, 180, 32)).not.toEqual(background);
  expect(sha(await mappingText())).toBe(before);
  expect((await readFolderMapping(page, FOLDER)).revision).toBe(1);
});

const treeList = () => page.getByRole('list', { name: 'Marking tree' });
const treeItem = (name: string) => treeList().getByRole('button', { name, exact: true });

/** Scrolls the windowed Tree until the row is drawn, and returns its item button. */
async function revealRow(name: string) {
  const item = treeItem(name);
  await treeList().hover();
  if ((await item.count()) === 0) {
    // Sweep from the top down in small steps, so no row is skipped between two readings.
    await page.mouse.wheel(0, -10_000);
    await page.waitForTimeout(100);
    for (let step = 0; step < 40 && (await item.count()) === 0; step++) {
      await page.mouse.wheel(0, 200);
      await page.waitForTimeout(60);
    }
  }
  await expect(item).toBeVisible();
  return item;
}

/** Selects a Tree row by its name. */
async function selectTreeRow(name: string): Promise<void> {
  await (await revealRow(name)).click();
}

test('R91.2 — a component container exports its drawing', async () => {
  await selectTreeRow('Save');
  await openRowMenu('Save');
  await runExport();
  const d = await decodeExport(2, [
    [40, 24],
    [1, 1],
  ]);
  expect([d.width, d.height]).toEqual([79, 48]);
  expect((await saves())[1]).toBe('Settings-e5a1a106.png');
  const centre = pixelOf(d, 40, 24);
  expect(centre[3]).toBeGreaterThan(0);
  expect(centre).not.toEqual(pixelOf(d, 1, 1));
});

// Screen geometry: the host publishes the viewport and the containers' boxes in canvas units.

const host = () => page.locator('.canvas-host');

async function containerIdOf(name: string): Promise<string> {
  const parsed = JSON.parse(await mappingText()) as {
    containers: { id: string; name: string }[];
  };
  const found = parsed.containers.find((c) => c.name === name);
  if (!found) throw new Error(`no container ${name}`);
  return found.id;
}

/** The screen point of a pixel of a container (`null`: a point of the canvas itself, in canvas units). */
async function screenPoint(
  container: string | null,
  px: number,
  py: number,
): Promise<Point> {
  const [vx = 0, vy = 0, scale = 1] = ((await host().getAttribute('data-viewport')) ?? '')
    .split(' ')
    .map(Number);
  let wx = px;
  let wy = py;
  if (container !== null) {
    const id = await containerIdOf(container);
    const entry = ((await host().getAttribute('data-container-boxes')) ?? '')
      .split(';')
      .map((e) => e.split(' '))
      .find((e) => e[0] === id);
    if (!entry) throw new Error(`no box for ${container}`);
    const [, bx = 0, by = 0, , , cs = 1] = entry.map((v, i) => (i === 0 ? 0 : Number(v)));
    wx = bx + px * cs;
    wy = by + py * cs;
  }
  const box = await host().boundingBox();
  if (!box) throw new Error('canvas has no size');
  return { x: box.x + vx + wx * scale, y: box.y + vy + wy * scale };
}

/** The view after it stops changing (the fit animates): three equal readings in a row. */
async function settledView(): Promise<void> {
  let last: string | null = null;
  let same = 0;
  await expect
    .poll(
      async () => {
        const now = await host().getAttribute('data-viewport');
        same = now === last ? same + 1 : 0;
        last = now;
        return same;
      },
      { intervals: [100], timeout: 10_000 },
    )
    .toBeGreaterThanOrEqual(3);
}

async function fitSelection(): Promise<void> {
  await page.getByRole('button', { name: 'Fit selection' }).click();
  await settledView();
}

/** The markings of the disk's `mapping.json`, by name (the first of that name in `container`). */
async function diskMarking(name: string) {
  // The save is debounced: wait for the marking to reach the disk.
  await expect
    .poll(async () =>
      (await readFolderMapping(page, FOLDER)).markings.some((m) => m.name === name),
    )
    .toBe(true);
  const mapping = await readFolderMapping(page, FOLDER);
  return mapping.markings.find((m) => m.name === name)!;
}

test('R91.3 — a component and a plain marking export their bounding box', async () => {
  await page.keyboard.press('Escape');
  await selectTreeRow('Settings');
  await fitSelection();
  // Draw `Plain` over an empty place of Settings (container pixels 250,250 to 340,330).
  await setMode(page, 'Draw');
  await drag(
    page,
    await screenPoint('Settings', 250, 250),
    await screenPoint('Settings', 340, 330),
  );
  await page.getByPlaceholder('No name').fill('Plain');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () =>
      (await readFolderMapping(page, FOLDER)).markings.some((m) => m.name === 'Plain'),
    )
    .toBe(true);
  await setMode(page, 'Navigate');
  await page.keyboard.press('Escape');
  const plain = await diskMarking('Plain');
  const save = await diskMarking('Save');
  expect(plain.containerId).toBe(save.containerId);
  expect(plain.parentId).toBeNull();
  await selectTreeRow('Save');
  await (await revealRow('Plain')).click({ modifiers: ['Shift'] });
  await expect(page.locator('.statusbar')).toContainText('2 items selected');
  const at = await screenPoint('Settings', save.rect.x + 40, save.rect.y + 20);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await runExport();
  const left = Math.min(plain.rect.x, save.rect.x);
  const top = Math.min(plain.rect.y, save.rect.y);
  const width =
    Math.max(plain.rect.x + plain.rect.width, save.rect.x + save.rect.width) - left;
  const height =
    Math.max(plain.rect.y + plain.rect.height, save.rect.y + save.rect.height) - top;
  expect((await saves())[2]).toBe('Settings-selection-2.png');
  const saveAt: [number, number] = [
    Math.round(save.rect.x + save.rect.width / 2 - left),
    Math.round(save.rect.y + save.rect.height / 2 - top),
  ];
  const plainAt: [number, number] = [
    Math.round(plain.rect.x + plain.rect.width / 2 - left),
    Math.round(plain.rect.y + plain.rect.height / 2 - top),
  ];
  const d = await decodeExport(3, [saveAt, plainAt]);
  expect([d.width, d.height]).toEqual([width, height]);
  expect(pixelOf(d, ...plainAt)).toEqual([255, 255, 255, 255]);
  const button = pixelOf(d, ...saveAt);
  expect(button[3]).toBe(255);
  expect(button).not.toEqual([255, 255, 255, 255]);
});

/** Opens the Marking tree window when a tool window (the Catalog) has taken its place. */
async function ensureTree(): Promise<void> {
  if ((await treeList().count()) === 0)
    await page.getByRole('button', { name: 'Marking tree', exact: true }).click();
  await expect(treeList()).toBeVisible();
}

test('R91.4 — a component on a container with a file is drawn over the file', async () => {
  await page.keyboard.press('Escape');
  await selectTreeRow('Login');
  const before = new Set(
    (await readFolderMapping(page, FOLDER)).markings.map((m) => m.id),
  );
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page.getByRole('button', { name: /^Add to container Login: Button$/ }).click();
  const added = await expect
    .poll(async () =>
      (await readFolderMapping(page, FOLDER)).markings.filter((m) => !before.has(m.id)),
    )
    .toHaveLength(1)
    .then(async () =>
      (await readFolderMapping(page, FOLDER)).markings.filter((m) => !before.has(m.id)),
    );
  const button = added[0]!;
  const login = await containerIdOf('Login');
  expect(button.containerId).toBe(login);
  await page.getByRole('button', { name: 'Close the Catalog window' }).click();
  await ensureTree();
  await openRowMenu('Login');
  await runExport();
  expect((await saves())[3]).toBe('Login.png');
  const centre: [number, number] = [
    Math.round(button.rect.x + button.rect.width / 2),
    Math.round(button.rect.y + button.rect.height / 2),
  ];
  const corner: [number, number] = [5, 5];
  const exported = await decodeExport(4, [centre, corner]);
  expect([exported.width, exported.height]).toEqual([360, 520]);
  await stageFile('__orig-login.png', original.get('images/login.png')!);
  const base = await decodeOpfsFile('__orig-login.png', [centre, corner]);
  expect([base.width, base.height]).toEqual([360, 520]);
  expect(pixelOf(exported, ...corner)).toEqual(pixelOf(base, ...corner));
  expect(pixelOf(exported, ...centre)).not.toEqual(pixelOf(base, ...centre));
  expect(await folderFileSha('images/login.png')).toBe(
    createHash('sha256').update(original.get('images/login.png')!).digest('hex'),
  );
});

test('R91.5 — a region over a file with no component is the crop of the file', async () => {
  await page.keyboard.press('Escape');
  await ensureTree();
  const form = await diskMarking('Form');
  expect(form.rect).toEqual({ x: 20, y: 124, width: 450, height: 293 });
  await selectTreeRow('Form');
  await openRowMenu('Form');
  await runExport();
  expect((await saves())[4]).toBe(`Sign-up-${form.id.slice(0, 8)}.png`);
  const crop = await decodeExport(5, [[10, 10]]);
  expect([crop.width, crop.height]).toEqual([450, 293]);
  await stageFile('__orig-signup.png', original.get('images/signup.png')!);
  const file = await decodeOpfsFile('__orig-signup.png', [[30, 134]]);
  expect([file.width, file.height]).toEqual([484, 450]);
  expect(pixelOf(crop, 10, 10)).toEqual(pixelOf(file, 30, 134));
});

test('R91.6 — a component on the canvas exports in canvas units', async () => {
  await page.keyboard.press('Escape');
  await selectTreeRow('Note · Sign up');
  await fitSelection();
  await page.keyboard.press('Control+-');
  await page.keyboard.press('Control+-');
  await page.keyboard.press('Escape');
  await settledView();
  const componentsBefore = Number((await host().getAttribute('data-components')) ?? 0);
  await setMode(page, 'Draw');
  await drag(page, await screenPoint(null, 20, 1200), await screenPoint(null, 130, 1260));
  await page.getByPlaceholder('No name').fill('Cmp');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Add annotation…' }).click();
  await page
    .getByRole('group', { name: /Material 3/ })
    .getByRole('menuitem', { name: 'Components' })
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Button/ })
    .click();
  await expect(host()).toHaveAttribute('data-components', String(componentsBefore + 1));
  await setMode(page, 'Navigate');
  await page.keyboard.press('Escape');
  const drawn = await diskMarking('Cmp');
  const read = async () =>
    JSON.parse(await mappingText()) as {
      pages: { name: string }[];
      annotations: { markingId: string; type: { typeId: string } | null }[];
    };
  await expect
    .poll(async () =>
      (await read()).annotations.some(
        (a) => a.markingId === drawn.id && a.type?.typeId === 'button',
      ),
    )
    .toBe(true);
  const mapping = await read();
  // The rect is laid out by the component, in the same write as the annotation.
  const cmp = await diskMarking('Cmp');
  expect(cmp.containerId).toBeNull();
  const at = await screenPoint(
    null,
    cmp.rect.x + cmp.rect.width / 2,
    cmp.rect.y + cmp.rect.height / 2,
  );
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await expect(exportItem()).not.toHaveAttribute('title', /.+/);
  await runExport();
  const name = `${mapping.pages[0]!.name.replace(/\s+/g, '-')}-${cmp.id.slice(0, 8)}.png`;
  expect((await saves())[5]).toBe(name);
  const centre: [number, number] = [
    Math.round(cmp.rect.width / 2),
    Math.round(cmp.rect.height / 2),
  ];
  const d = await decodeExport(6, [centre]);
  expect([d.width, d.height]).toEqual([cmp.rect.width, cmp.rect.height]);
  expect(pixelOf(d, ...centre)[3]).toBeGreaterThan(0);
});

const NOT_FROM_CANVAS =
  'Only components can be exported from the canvas. Notes are not exported.';
const DIFFERENT_IMAGES =
  'The selected markings are on different images. Select markings on the same image.';

/** Right-clicks a screen point and reads the "Export image…" item. */
async function rightClick(at: Point): Promise<void> {
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await expect(exportItem()).toBeVisible();
}

/** The item is shown disabled with this tooltip, and a click on it opens no picker. */
async function expectDisabledItem(tooltip: string): Promise<void> {
  const item = exportItem();
  await expect(item).toBeDisabled();
  await expect(item).toHaveAttribute('title', tooltip);
  const before = await saves();
  await item.click({ force: true });
  await page.waitForTimeout(300);
  expect(await saves()).toEqual(before);
}

let afterSolta = '';

test('R91.7 — what stays disabled on the canvas', async () => {
  await page.keyboard.press('Escape');
  const beforeDrawing = sha(await mappingText());
  await setMode(page, 'Draw');
  await drag(
    page,
    await screenPoint(null, 230, 1210),
    await screenPoint(null, 330, 1260),
  );
  await page.getByPlaceholder('No name').fill('Solta');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () =>
      (await readFolderMapping(page, FOLDER)).markings.some((m) => m.name === 'Solta'),
    )
    .toBe(true);
  await setMode(page, 'Navigate');
  await page.keyboard.press('Escape');
  const solta = await diskMarking('Solta');
  const cmp = await diskMarking('Cmp');
  expect(solta.containerId).toBeNull();
  // The note is the one floating marking of the project.
  const mapping = await readFolderMapping(page, FOLDER);
  const note = mapping.markings.find((m) => m.floating);
  expect(note?.id.startsWith('b71eeec9')).toBe(true);
  expect(mapping.markings.filter((m) => m.floating)).toHaveLength(1);
  const soltaAt = await screenPoint(
    null,
    solta.rect.x + solta.rect.width / 2,
    solta.rect.y + solta.rect.height / 2,
  );
  const cmpAt = await screenPoint(
    null,
    cmp.rect.x + cmp.rect.width / 2,
    cmp.rect.y + cmp.rect.height / 2,
  );

  // A plain canvas marking.
  await rightClick(soltaAt);
  await expectDisabledItem(NOT_FROM_CANVAS);
  await page.keyboard.press('Escape');
  // The floating note.
  await page.keyboard.press('Escape');
  await rightClick(
    await screenPoint(
      null,
      note!.rect.x + note!.rect.width / 2,
      note!.rect.y + note!.rect.height / 2,
    ),
  );
  await expectDisabledItem(NOT_FROM_CANVAS);
  await page.keyboard.press('Escape');
  // A plain marking and a component, together.
  await page.keyboard.press('Escape');
  await page.mouse.click(soltaAt.x, soltaAt.y);
  await page.keyboard.down('Shift');
  await page.mouse.click(cmpAt.x, cmpAt.y);
  await page.keyboard.up('Shift');
  await expect(page.locator('.statusbar')).toContainText('2 items selected');
  await rightClick(cmpAt);
  await expectDisabledItem(NOT_FROM_CANVAS);
  await page.keyboard.press('Escape');
  // The component alone stays enabled, with no tooltip.
  await page.keyboard.press('Escape');
  await rightClick(cmpAt);
  await expect(exportItem()).toBeEnabled();
  await expect(exportItem()).not.toHaveAttribute('title', /.+/);
  await page.keyboard.press('Escape');

  // Disk: only the drawing of Solta changed the file; the clicks wrote nothing.
  afterSolta = sha(await mappingText());
  expect(afterSolta).not.toBe(beforeDrawing);
  await page.waitForTimeout(500);
  expect(sha(await mappingText())).toBe(afterSolta);
});

test('R91.8 — a selection on different images is still refused', async () => {
  await page.keyboard.press('Escape');
  await ensureTree();
  await selectTreeRow('Save');
  await (await revealRow('Sign in')).click({ modifiers: ['Shift'] });
  await expect(page.locator('.statusbar')).toContainText('2 items selected');
  await openRowMenu('Save');
  await expectDisabledItem(DIFFERENT_IMAGES);
  await page.keyboard.press('Escape');
  expect(sha(await mappingText())).toBe(afterSolta);
});

test('R91.9 — View mode keeps exporting', async () => {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.getByRole('button', { name: 'View', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await ensureTree();
  await openRowMenu('Settings');
  await runExport();
  expect((await saves())[6]).toBe('Settings.png');
  const container = await decodeExport(7);
  expect([container.width, container.height]).toEqual([360, 800]);
  await page.keyboard.press('Escape');
  const save = await diskMarking('Save');
  await selectTreeRow('Settings');
  await fitSelection();
  const at = await screenPoint(
    'Settings',
    save.rect.x + save.rect.width / 2,
    save.rect.y + save.rect.height / 2,
  );
  await rightClick(at);
  await expect(page.getByRole('menuitem', { name: 'Paste' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toHaveCount(0);
  await runExport();
  expect((await saves())[7]).toBe(`Settings-${save.id.slice(0, 8)}.png`);
  const button = await decodeExport(8);
  expect([button.width, button.height]).toEqual([79, 48]);
  expect(sha(await mappingText())).toBe(afterSolta);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

const NOT_IN_PROJECT =
  'This marking is not in the project yet. Apply the proposal first.';

let beforeProposal = '';

test('R91.10 — a proposal in review keeps existing markings exportable', async () => {
  beforeProposal = sha(await mappingText());
  // Open zip lives on the home screen: the folder project is saved, so closing it discards nothing.
  await page.getByRole('button', { name: /project actions/ }).click();
  await page.getByRole('menuitem', { name: 'Close project' }).click();
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'proposal-example.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(readFileSync('examples/proposal-example.zip')),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await installSpy();
  await page.keyboard.press('Control+Shift+7');
  await page
    .getByRole('button', { name: /^Review/ })
    .first()
    .click();
  await expect(page.getByText('Read-only').first()).toBeVisible();
  // An existing marking: the review does not turn the item off.
  await openRowMenu('Checkout header');
  await expect(exportItem()).toBeEnabled();
  await expect(exportItem()).not.toHaveAttribute('title', /.+/);
  await page.keyboard.press('Escape');
  // A proposed marking (created by the proposal, on a proposed image): disabled with a tooltip.
  await openRowMenu('Success message');
  await expectDisabledItem(NOT_IN_PROJECT);
  await page.keyboard.press('Escape');
  await expect(page.getByText('Read-only').first()).toBeVisible();
  expect(await saves()).toEqual([]);
  await page.getByRole('button', { name: 'Exit review' }).click();
  // Disk: nothing was applied or written to the folder.
  expect(sha(await mappingText())).toBe(beforeProposal);
});

test('R91.11 — without the save picker the export downloads the file', async () => {
  const before = sha(await mappingText());
  // The same tab without `showSaveFilePicker`, then the folder again from the home screen.
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });
  await page.reload();
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  expect(
    await page.evaluate(() => typeof Reflect.get(window, 'showSaveFilePicker')),
  ).toBe('undefined');
  await ensureTree();
  await openRowMenu('Settings');
  await expect(exportItem()).toBeEnabled();
  const download = page.waitForEvent('download');
  await exportItem().click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Settings.png');
  await expect(
    page.getByText('Download started. Check your downloads folder.'),
  ).toBeVisible();
  const bytes = new Uint8Array(await readFile(await file.path()));
  await stageFile('__download.png', bytes);
  const d = await decodeOpfsFile('__download.png');
  expect(d.signature).toBe(true);
  expect([d.width, d.height]).toEqual([360, 800]);
  // Disk: the project file is the one it was; an export writes nothing.
  expect(sha(await mappingText())).toBe(before);
  expect(before).toBe(afterSolta);
});
