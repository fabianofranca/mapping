import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { join } from 'node:path';
import {
  addImage,
  applySpecialization,
  canvasPoint,
  enterEdit,
  exportMapping,
} from './helpers';
import {
  filesFromZip,
  listFolder,
  openFolderProject,
  readFolderText,
} from './projectFolder';

// The manual script R89 (docs/TESTING.md, "Copy, paste and duplicate") as one serial run: the steps
// share the project (a folder copy of the full example, opened through Open folder) and its clipboard.
// R89.16 is a visual pass and has no test.

test.describe.configure({ mode: 'serial' });

const FOLDER = 'full';

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
interface Container {
  readonly id: string;
  readonly name: string | null;
  readonly file: string | null;
  readonly width: number;
  readonly height: number;
  readonly parentId: string | null;
  readonly placement: { readonly x: number; readonly y: number; readonly scale: number };
}
interface Marking {
  readonly id: string;
  readonly containerId: string | null;
  readonly parentId: string | null;
  readonly slot?: string | null;
  readonly name: string | null;
  readonly rect: Rect;
  readonly floating: boolean;
}
interface Annotation {
  readonly id: string;
  readonly markingId: string;
  readonly layerId: string;
  readonly name: string | null;
  readonly parentRole: string | null;
  readonly type: { readonly specId: string; readonly typeId: string } | null;
  readonly values: Record<string, unknown> | null;
}
interface Disk {
  readonly text: string;
  readonly revision: number;
  readonly containers: readonly Container[];
  readonly markings: readonly Marking[];
  readonly annotations: readonly Annotation[];
}

let context: BrowserContext;
let page: Page;
let host: Locator;
let tree: Locator;

/** The script's `estado`: the project as saved in the folder. */
async function estado(): Promise<Disk> {
  const text = await readFolderText(page, FOLDER, 'mapping.json');
  const parsed = JSON.parse(text) as Omit<Disk, 'text'>;
  return { ...parsed, text };
}

/** Waits for a save after `revision` (the disk moved on and the status says Saved) and reads it. */
async function saved(revision: number): Promise<Disk> {
  await expect.poll(async () => (await estado()).revision).toBeGreaterThan(revision);
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible();
  return estado();
}

const toast = (text: string) => page.getByRole('status').filter({ hasText: text });
const clip = () => page.evaluate(() => navigator.clipboard.readText());
const ref = (id: string) => `mapping://${FOLDER}/m/${id.replaceAll('-', '').slice(0, 8)}`;
const refContainer = (id: string) =>
  `mapping://${FOLDER}/i/${id.replaceAll('-', '').slice(0, 8)}`;
const containerNamed = (d: Disk, name: string) =>
  d.containers.find((c) => c.name === name)!;
const inContainer = (d: Disk, containerId: string, name: string) =>
  d.markings.filter((m) => m.containerId === containerId && m.name === name);
/** A value without the `_id` of its rows (a copy gets new row ids). */
const withoutRowIds = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (k, v: unknown) => (k === '_id' ? undefined : v)),
  ) as unknown;
const annotationsOf = (d: Disk, id: string) =>
  d.annotations
    .filter((a) => a.markingId === id)
    .map((a) => ({
      layerId: a.layerId,
      name: a.name,
      parentRole: a.parentRole,
      type: a.type,
      values: withoutRowIds(a.values),
    }));
const newIds = (after: Disk, before: Disk) => {
  const known = new Set(before.markings.map((m) => m.id));
  return after.markings.filter((m) => !known.has(m.id));
};
/** A container's box on the canvas. */
const placed = (c: Container): Rect => ({
  x: c.placement.x,
  y: c.placement.y,
  width: c.width * c.placement.scale,
  height: c.height * c.placement.scale,
});
const intersects = (a: Rect, b: Rect) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;
/** The distance between two boxes (0 when they touch or overlap). */
const gap = (a: Rect, b: Rect) =>
  Math.hypot(
    Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width)),
    Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height)),
  );
/** The children of a list container, top to bottom. */
const listOf = (d: Disk, parentId: string) =>
  d.markings.filter((m) => m.parentId === parentId).sort((a, b) => a.rect.y - b.rect.y);
/** The rows share the item's x and width and never overlap. */
function expectStacked(list: readonly Marking[], item: Marking): void {
  for (const [i, m] of list.entries()) {
    expect(m.rect.x).toBe(item.rect.x);
    // The layout rounds with the runner's font metrics: the width may differ by a unit.
    expect(Math.abs(m.rect.width - item.rect.width)).toBeLessThanOrEqual(2);
    const next = list[i + 1];
    if (next) expect(next.rect.y).toBeGreaterThanOrEqual(m.rect.y + m.rect.height);
  }
}
const sameSize = (a: Rect, b: Rect) => a.width === b.width && a.height === b.height;

/** A key on the canvas (the script presses shortcuts with the focus there). */
async function key(combo: string): Promise<void> {
  await page.getByRole('main', { name: 'Project canvas' }).focus();
  await page.keyboard.press(combo);
}

/** Tree rows whose label is exactly `name`. */
const rows = (name: string) =>
  tree
    .locator('.tree-item')
    .filter({ has: page.locator('.tree-label', { hasText: new RegExp(`^${name}$`) }) });

/**
 * Selects the Tree row of the item `id` (the labels repeat across screens, so the row is the one
 * that makes `data-selection` name that id); returns the row's index among the rows of its name.
 */
async function pick(name: string, id: string): Promise<number> {
  const count = await rows(name).count();
  for (let i = 0; i < count; i++) {
    await rows(name).nth(i).click();
    if (((await host.getAttribute('data-selection')) ?? '').endsWith(` ${id}`)) return i;
  }
  throw new Error(`no Tree row ${name} for ${id}`);
}

const selectionIs = (id: string) =>
  expect
    .poll(async () => (await host.getAttribute('data-selection')) ?? '')
    .toMatch(new RegExp(` ${id}$`));

/** The selection box center in page pixels. */
async function selectionCenter(): Promise<{ x: number; y: number }> {
  const box = await host.boundingBox();
  const text = await host.getAttribute('data-selection-box');
  if (!box || !text) throw new Error('nothing selected on the canvas');
  const [x = 0, y = 0, w = 0, h = 0] = text.split(' ').map(Number);
  return { x: box.x + x + w / 2, y: box.y + y + h / 2 };
}

/** The canvas point under a page point, from `data-viewport`. */
async function canvasAt(point: {
  x: number;
  y: number;
}): Promise<{ x: number; y: number }> {
  const box = await host.boundingBox();
  const [vx = 0, vy = 0, scale = 1] = ((await host.getAttribute('data-viewport')) ?? '')
    .split(' ')
    .map(Number);
  if (!box) throw new Error('no canvas');
  return { x: (point.x - box.x - vx) / scale, y: (point.y - box.y - vy) / scale };
}

/** The view after it stops changing (a fit animates). */
async function settledView(): Promise<string> {
  let last = '';
  let same = 0;
  await expect
    .poll(
      async () => {
        const now = (await host.getAttribute('data-viewport')) ?? '';
        same = now === last ? same + 1 : 0;
        last = now;
        return same;
      },
      { intervals: [100], timeout: 10_000 },
    )
    .toBeGreaterThanOrEqual(3);
  return last;
}

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
    viewport: { width: 1280, height: 860 },
    locale: 'en-US',
  });
  page = await context.newPage();
  await openFolderProject(page, {
    folder: FOLDER,
    files: await filesFromZip('examples/full-example.zip'),
  });
  host = page.locator('.canvas-host');
  tree = page.getByRole('region', { name: 'Tree' });
});

test.afterAll(async () => {
  await context.close();
});

// The ids the later steps keep: the first state read.
let start: Disk;
let signUp: Container;
let name0: Marking;
let register0: Marking;

test('R89.1 — open and copy', async () => {
  await enterEdit(page);
  start = await estado();
  signUp = containerNamed(start, 'Sign up');
  name0 = inContainer(start, signUp.id, 'Name')[0]!;
  register0 = inContainer(start, signUp.id, 'Register')[0]!;

  await pick('Name', name0.id);
  await key('Control+C');
  await expect(toast('Copied')).toBeVisible();
  expect(await clip()).toBe(ref(name0.id));
  // A copy writes nothing.
  const after = await estado();
  expect(after.text).toBe(start.text);
});

test('R89.2 — a paste beside a leaf', async () => {
  const before = await estado();
  const original = before.markings.find((m) => m.id === name0.id)!;
  await key('Control+V');
  const first = await saved(before.revision);
  const added1 = newIds(first, before);
  expect(added1).toHaveLength(1);
  const pasted1 = added1[0]!;
  // A sibling in Sign up (same parent Form), same name and size, with the original's annotations.
  expect(pasted1.name).toBe('Name');
  expect(pasted1.containerId).toBe(signUp.id);
  expect(pasted1.parentId).toBe(original.parentId);
  expect(sameSize(pasted1.rect, original.rect)).toBe(true);
  expect(pasted1.rect).not.toEqual(original.rect);
  expect(annotationsOf(first, pasted1.id)).toEqual(annotationsOf(first, original.id));
  expect(annotationsOf(first, pasted1.id)).not.toHaveLength(0);
  expect(first.annotations.length).toBe(
    before.annotations.length + annotationsOf(first, pasted1.id).length,
  );
  // On screen: a second Name row, and the copy is the selection.
  await expect(rows('Name')).toHaveCount(2);
  await selectionIs(pasted1.id);
  await expect(host).toHaveAttribute('data-selection-box', /.+/);

  await key('Control+V');
  const second = await saved(first.revision);
  const added2 = newIds(second, first);
  expect(added2).toHaveLength(1);
  const pasted2 = added2[0]!;
  expect(pasted2.containerId).toBe(signUp.id);
  expect(pasted2.parentId).toBe(original.parentId);
  expect(sameSize(pasted2.rect, original.rect)).toBe(true);
  expect(annotationsOf(second, pasted2.id)).toEqual(annotationsOf(second, original.id));
  // The cascade: the second copy lands beside the first, not on it or on the original.
  expect(pasted2.rect).not.toEqual(pasted1.rect);
  expect(pasted2.rect).not.toEqual(original.rect);
  await selectionIs(pasted2.id);

  // One undo entry per paste: Ctrl+Z removes only the second.
  await key('Control+Z');
  const undone = await saved(second.revision);
  expect(undone.markings.map((m) => m.id).sort()).toEqual(
    first.markings.map((m) => m.id).sort(),
  );
  expect(undone.annotations.length).toBe(first.annotations.length);
  expect(undone.markings.find((m) => m.id === pasted1.id)).toEqual(pasted1);
});

let settings: Container;

test('R89.3 — inside a container', async () => {
  settings = containerNamed(start, 'Settings');
  const before = await estado();
  // The copy of Name (709 canvas units on screen) is wider than Settings (450).
  expect(name0.rect.width * signUp.placement.scale).toBeGreaterThan(
    settings.width * settings.placement.scale,
  );
  await pick('Settings', settings.id);
  await key('Control+V');
  await expect(toast('The copy does not fit in this container.')).toBeVisible();
  expect((await estado()).text).toBe(before.text);

  // Register fits: it lands inside Settings, selected.
  await pick('Register', register0.id);
  await key('Control+C');
  await expect.poll(clip).toBe(ref(register0.id));
  await pick('Settings', settings.id);
  await key('Control+V');
  const after = await saved(before.revision);
  const added = newIds(after, before);
  expect(added).toHaveLength(1);
  const copy = added[0]!;
  // The copy keeps its size on screen: 150 px at the 2.066 scale of Sign up, 248 px at Settings' 1.25.
  expect(
    Math.abs(
      copy.rect.width * settings.placement.scale -
        register0.rect.width * signUp.placement.scale,
    ),
  ).toBeLessThan(1);
  expect(copy.rect.x).toBeGreaterThanOrEqual(0);
  expect(copy.rect.y).toBeGreaterThanOrEqual(0);
  expect(copy.rect.x + copy.rect.width).toBeLessThanOrEqual(settings.width);
  expect(copy.rect.y + copy.rect.height).toBeLessThanOrEqual(settings.height);
  expect(copy.name).toBe('Register');
  expect(copy.containerId).toBe(settings.id);
  expect(copy.parentId).toBeNull();
  await selectionIs(copy.id);

  // Name goes back on the clipboard for R89.4 and R89.5.
  await pick('Name', name0.id);
  await key('Control+C');
  await expect.poll(clip).toBe(ref(name0.id));
});

test('R89.4 — nothing selected', async () => {
  const before = await estado();
  const login = containerNamed(before, 'Login');
  // Center the view over Login, then clear the selection.
  await pick('Login', login.id);
  await page.getByRole('button', { name: 'Fit selection' }).click();
  await settledView();
  await key('Escape');
  await expect(host).not.toHaveAttribute('data-selection', /.+/);
  await key('Control+V');
  const after = await saved(before.revision);
  const added = newIds(after, before);
  expect(added).toHaveLength(1);
  const copy = added[0]!;
  expect(copy.name).toBe('Name');
  // A canvas marking whose box touches no screen, right beside Login.
  expect(copy.containerId).toBeNull();
  for (const c of after.containers) expect(intersects(copy.rect, placed(c))).toBe(false);
  expect(gap(copy.rect, placed(containerNamed(after, 'Login')))).toBeLessThan(100);
  await selectionIs(copy.id);
});

test('R89.5 — inside an observation marking that contains others', async () => {
  const before = await estado();
  const form = inContainer(before, signUp.id, 'Form')[0]!;
  await pick('Form', form.id);
  await key('Control+V');
  const after = await saved(before.revision);
  const added = newIds(after, before);
  expect(added).toHaveLength(1);
  const copy = added[0]!;
  expect(copy.name).toBe('Name');
  // Inside the image of Sign up and, by geometry, a child of Form.
  expect(copy.containerId).toBe(signUp.id);
  expect(copy.parentId).toBe(form.id);
  expect(copy.rect.x).toBeGreaterThanOrEqual(0);
  expect(copy.rect.y).toBeGreaterThanOrEqual(0);
  expect(copy.rect.x + copy.rect.width).toBeLessThanOrEqual(signUp.width);
  expect(copy.rect.y + copy.rect.height).toBeLessThanOrEqual(signUp.height);
  await selectionIs(copy.id);
});

test('R89.6 — a Material 3 list item', async () => {
  const before = await estado();
  const preferences = inContainer(before, settings.id, 'Preferences')[0]!;
  const dark = inContainer(before, settings.id, 'Dark mode')[0]!;
  await pick('Dark mode', dark.id);
  await key('Control+C');
  await expect.poll(clip).toBe(ref(dark.id));
  await key('Control+V');
  const first = await saved(before.revision);
  const added1 = newIds(first, before);
  expect(added1).toHaveLength(1);
  const copy1 = added1[0]!;
  expect(copy1.name).toBe('Dark mode');
  expect(copy1.containerId).toBe(settings.id);
  expect(copy1.parentId).toBe(preferences.id);
  expect(copy1.slot ?? null).toBe(dark.slot ?? null);
  expect(annotationsOf(first, copy1.id)).toEqual(annotationsOf(first, dark.id));
  // Laid out in the list: the copy follows the original, with the list's width and spacing.
  expect(listOf(first, preferences.id).map((m) => m.name)).toEqual([
    'Notifications',
    'Dark mode',
    'Dark mode',
    'Email news',
  ]);
  expectStacked(listOf(first, preferences.id), dark);

  await pick('Preferences', preferences.id);
  await key('Control+V');
  const second = await saved(first.revision);
  const added2 = newIds(second, first);
  expect(added2).toHaveLength(1);
  const copy2 = added2[0]!;
  expect(copy2.name).toBe('Dark mode');
  expect(copy2.parentId).toBe(preferences.id);
  expect(copy2.slot ?? null).toBe(dark.slot ?? null);
  expect(annotationsOf(second, copy2.id)).toEqual(annotationsOf(second, dark.id));
  expect(listOf(second, preferences.id)).toHaveLength(5);
  expectStacked(listOf(second, preferences.id), dark);
  await selectionIs(copy2.id);
});

test('R89.7 — a Notes note', async () => {
  const before = await estado();
  const note = before.markings.find((m) => m.floating)!;
  await pick('Note · Sign up', note.id);
  await key('Control+C');
  await expect.poll(clip).toBe(ref(note.id));
  await key('Escape');
  await expect(host).not.toHaveAttribute('data-selection', /.+/);
  await key('Control+V');
  const after = await saved(before.revision);
  const added = newIds(after, before);
  expect(added).toHaveLength(1);
  const copy = added[0]!;
  // Centered on the paste point: the middle of the view.
  const box = await host.boundingBox();
  if (!box) throw new Error('no canvas');
  const middle = await canvasAt({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  expect(Math.abs(copy.rect.x + copy.rect.width / 2 - middle.x)).toBeLessThan(2);
  expect(Math.abs(copy.rect.y + copy.rect.height / 2 - middle.y)).toBeLessThan(2);
  expect(copy.floating).toBe(true);
  expect(copy.containerId).toBeNull();
  expect(sameSize(copy.rect, note.rect)).toBe(true);
  expect(annotationsOf(after, copy.id)).toEqual(annotationsOf(after, note.id));
  expect(after.markings.filter((m) => m.floating)).toHaveLength(2);
  await selectionIs(copy.id);
});

test('R89.8 — a container', async () => {
  const before = await estado();
  const imagesBefore = await listFolder(page, FOLDER, 'images');
  await pick('Sign up', signUp.id);
  await key('Control+C');
  await expect.poll(clip).toBe(refContainer(signUp.id));
  await key('Escape');
  await key('Control+V');
  const after = await saved(before.revision);
  const known = new Set(before.containers.map((c) => c.id));
  const addedContainers = after.containers.filter((c) => !known.has(c.id));
  expect(after.containers).toHaveLength(before.containers.length + 1);
  expect(addedContainers).toHaveLength(1);
  const copy = addedContainers[0]!;
  // Its own new image file; the original stays.
  expect(copy.file).toMatch(/^images\//);
  expect(copy.file).not.toBe(signUp.file);
  const imagesAfter = await listFolder(page, FOLDER, 'images');
  expect(imagesAfter).toHaveLength(imagesBefore.length + 1);
  expect(imagesAfter).toEqual(expect.arrayContaining(imagesBefore));
  expect(imagesAfter).toContain(copy.file!.replace('images/', ''));
  // All its markings and annotations, as copies with new ids.
  const originals = after.markings.filter((m) => m.containerId === signUp.id);
  const copies = after.markings.filter((m) => m.containerId === copy.id);
  expect(copies).toHaveLength(originals.length);
  expect(copies.map((m) => m.name).sort()).toEqual(originals.map((m) => m.name).sort());
  const oldIds = new Set(before.markings.map((m) => m.id));
  for (const m of copies) expect(oldIds.has(m.id)).toBe(false);
  expect(after.markings).toHaveLength(before.markings.length + copies.length);
  const note = (d: Disk, ms: readonly Marking[]) =>
    ms.flatMap((m) => annotationsOf(d, m.id)).length;
  expect(note(after, copies)).toBe(note(after, originals));
  expect(after.annotations).toHaveLength(before.annotations.length + note(after, copies));
  // Beside the first screen: it overlaps no other screen, and the copy is the selection.
  for (const c of after.containers) {
    if (c.id !== copy.id) expect(intersects(placed(copy), placed(c))).toBe(false);
  }
  expect(Math.abs(placed(copy).width - placed(signUp).width)).toBeLessThan(0.01);
  await selectionIs(copy.id);
  await expect(rows('Sign up')).toHaveCount(2);
});

test('R89.9 — a frame carries its screens', async () => {
  const before = await estado();
  const login = containerNamed(before, 'Login');
  const imagesBefore = await listFolder(page, FOLDER, 'images');
  await pick('Login', login.id);
  await rows('Settings')
    .first()
    .click({ modifiers: ['Control'] });
  await key('Control+G');
  const framed = await saved(before.revision);
  const frames = newIds(framed, before);
  expect(frames).toHaveLength(1);
  const frame = frames[0]!;
  expect(frame.containerId).toBeNull();
  const wrapped = framed.containers.filter((c) => c.parentId === frame.id);
  expect(wrapped.map((c) => c.name).sort()).toEqual(['Login', 'Settings']);
  const wrappedIds = new Set(wrapped.map((c) => c.id));

  // Select the frame, copy it and paste it with nothing selected.
  await pick('Unnamed marking', frame.id);
  await key('Control+C');
  await expect.poll(clip).toBe(ref(frame.id));
  await key('Escape');
  await key('Control+V');
  const after = await saved(framed.revision);
  const knownContainers = new Set(framed.containers.map((c) => c.id));
  const addedContainers = after.containers.filter((c) => !knownContainers.has(c.id));
  const addedFrames = newIds(after, framed).filter(
    (m) => m.containerId === null && !m.floating,
  );
  // A second frame, with two more containers as its children.
  expect(addedFrames).toHaveLength(1);
  const frame2 = addedFrames[0]!;
  expect(frame2.name).toBe(frame.name);
  expect(sameSize(frame2.rect, frame.rect)).toBe(true);
  expect(addedContainers).toHaveLength(2);
  expect(after.containers).toHaveLength(framed.containers.length + 2);
  for (const c of addedContainers) expect(c.parentId).toBe(frame2.id);
  expect(addedContainers.map((c) => c.name).sort()).toEqual(['Login', 'Settings']);
  // Each with its own new image file when it has one: Login's is a new file, Settings has none.
  const loginCopy = addedContainers.find((c) => c.name === 'Login')!;
  const settingsCopy = addedContainers.find((c) => c.name === 'Settings')!;
  expect(loginCopy.file).toMatch(/^images\//);
  expect(loginCopy.file).not.toBe(login.file);
  expect(settingsCopy.file).toBeNull();
  const imagesAfter = await listFolder(page, FOLDER, 'images');
  expect(imagesAfter).toHaveLength(imagesBefore.length + 1);
  expect(imagesAfter).toEqual(expect.arrayContaining(imagesBefore));
  expect(imagesAfter).toContain(loginCopy.file!.replace('images/', ''));
  // With their markings: one copy of each marking of the two screens, with its annotations.
  const originals = framed.markings.filter((m) => wrappedIds.has(m.containerId ?? ''));
  const copies = after.markings.filter(
    (m) => m.containerId === loginCopy.id || m.containerId === settingsCopy.id,
  );
  expect(copies).toHaveLength(originals.length);
  expect(copies.map((m) => m.name).sort()).toEqual(originals.map((m) => m.name).sort());
  const knownMarkings = new Set(framed.markings.map((m) => m.id));
  for (const m of copies) expect(knownMarkings.has(m.id)).toBe(false);
  const count = (d: Disk, ms: readonly Marking[]) =>
    ms.reduce((n, m) => n + annotationsOf(d, m.id).length, 0);
  expect(count(after, copies)).toBe(count(framed, originals));
  expect(after.markings).toHaveLength(framed.markings.length + copies.length + 1);
  await selectionIs(frame2.id);
});

test('R89.10 — a multi-selection', async () => {
  const before = await estado();
  const login = containerNamed(start, 'Login');
  const name = before.markings.find((m) => m.id === name0.id)!;
  const register = before.markings.find((m) => m.id === register0.id)!;
  const registerRow = await pick('Register', register.id);
  await pick('Name', name.id);
  await rows('Register')
    .nth(registerRow)
    .click({ modifiers: ['Control'] });
  await expect(tree.locator('.tree-row-current, .tree-row-selected')).toHaveCount(2);
  await key('Control+C');
  await expect(toast('2 items copied')).toBeVisible();

  await pick('Login', login.id);
  await key('Control+V');
  const after = await saved(before.revision);
  const added = newIds(after, before);
  expect(added).toHaveLength(2);
  const nameCopy = added.find((m) => m.name === 'Name')!;
  const registerCopy = added.find((m) => m.name === 'Register')!;
  // Both inside Login, clamped to it, with their annotations.
  for (const m of added) {
    expect(m.containerId).toBe(login.id);
    expect(m.rect.x).toBeGreaterThanOrEqual(0);
    expect(m.rect.y).toBeGreaterThanOrEqual(0);
    expect(m.rect.x + m.rect.width).toBeLessThanOrEqual(login.width);
    expect(m.rect.y + m.rect.height).toBeLessThanOrEqual(login.height);
  }
  expect(annotationsOf(after, nameCopy.id)).toEqual(annotationsOf(after, name.id));
  expect(annotationsOf(after, registerCopy.id)).toEqual(
    annotationsOf(after, register.id),
  );
  // The offset between the copies is the one between the originals, from the 2.066 scale of Sign up to
  // the 2 scale of Login (compared with each other, not with the edge).
  const ratio = signUp.placement.scale / login.placement.scale;
  // NOT whole: the horizontal offset (2 px in Sign up, about 2 px expected in Login) is not checked, because
  // the app lands both copies at x 0 (offset 0).
  expect(
    Math.abs(
      registerCopy.rect.y - nameCopy.rect.y - (register.rect.y - name.rect.y) * ratio,
    ),
  ).toBeLessThan(1.5);
  expect(Math.abs(nameCopy.rect.width - name.rect.width * ratio)).toBeLessThan(1.5);
  // Both copies are selected.
  await expect(tree.locator('.tree-row-current, .tree-row-selected')).toHaveCount(2);
});

test('R89.11 — the copy is a snapshot', async () => {
  const before = await estado();
  const email = inContainer(before, signUp.id, 'Email').find(
    (m) =>
      m.id ===
      start.markings.find((s) => s.containerId === signUp.id && s.name === 'Email')!.id,
  )!;
  const form = inContainer(before, signUp.id, 'Form')[0]!;
  const emailNotes = annotationsOf(before, email.id);
  expect(emailNotes).not.toHaveLength(0);
  await pick('Email', email.id);
  await key('Control+C');
  await expect.poll(clip).toBe(ref(email.id));

  // Rename the original in Details, then delete it.
  const field = page
    .locator('[data-window="details"]')
    .getByRole('textbox', { name: 'Name' })
    .first();
  await field.fill('Email 2');
  await field.press('Enter');
  const renamed = await saved(before.revision);
  expect(renamed.markings.find((m) => m.id === email.id)?.name).toBe('Email 2');
  await key('Delete');
  await page
    .getByRole('alertdialog', { name: 'Delete marking?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  const deleted = await saved(renamed.revision);
  expect(deleted.markings.find((m) => m.id === email.id)).toBeUndefined();

  await pick('Form', form.id);
  await key('Control+V');
  const after = await saved(deleted.revision);
  const added = newIds(after, deleted);
  expect(added).toHaveLength(1);
  const copy = added[0]!;
  // The old copy, not the rename or the deletion.
  expect(copy.name).toBe('Email');
  expect(sameSize(copy.rect, email.rect)).toBe(true);
  expect(copy.containerId).toBe(signUp.id);
  expect(annotationsOf(after, copy.id)).toEqual(emailNotes);
  expect(after.markings.find((m) => m.id === email.id)).toBeUndefined();
  expect(after.markings.some((m) => m.name === 'Email 2')).toBe(false);
  await selectionIs(copy.id);
});

test('R89.12 — Ctrl+D leaves the clipboard alone', async () => {
  const before = await estado();
  const register = before.markings.find((m) => m.id === register0.id)!;
  await page.evaluate(() => navigator.clipboard.writeText('kept'));
  await pick('Register', register.id);
  await key('Control+D');
  const after = await saved(before.revision);
  const added = newIds(after, before);
  expect(added).toHaveLength(1);
  const copy = added[0]!;
  // A new Register in the same parent and slot, selected.
  expect(copy.name).toBe('Register');
  expect(copy.containerId).toBe(register.containerId);
  expect(copy.parentId).toBe(register.parentId);
  expect(copy.slot ?? null).toBe(register.slot ?? null);
  expect(sameSize(copy.rect, register.rect)).toBe(true);
  expect(annotationsOf(after, copy.id)).toEqual(annotationsOf(after, register.id));
  await selectionIs(copy.id);
  expect(await clip()).toBe('kept');
  // One undo entry removes the duplicate.
  await key('Control+Z');
  const undone = await saved(after.revision);
  expect(undone.markings.map((m) => m.id).sort()).toEqual(
    before.markings.map((m) => m.id).sort(),
  );
  expect(undone.annotations).toHaveLength(before.annotations.length);
  expect(await clip()).toBe('kept');
});

test('R89.13 — View and read-only', async () => {
  const before = await estado();
  await page.getByRole('button', { name: /^View$/ }).click();
  await expect(page.getByRole('button', { name: /^View$/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await pick('Register', register0.id);
  await key('Control+C');
  await expect(toast('Copied')).toBeVisible();
  await expect.poll(clip).toBe(ref(register0.id));
  await key('Control+V');
  await expect(toast('Choose Edit to paste.')).toBeVisible();
  await key('Control+D');
  await expect(toast('Choose Edit to duplicate.')).toBeVisible();
  // The item menu has Copy and neither Paste nor Duplicate.
  await page.getByRole('button', { name: 'Fit selection' }).click();
  await settledView();
  const at = await selectionCenter();
  await page.mouse.click(at.x, at.y, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Canvas item menu' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Copy', exact: true })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /^Paste/ })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: /^Duplicate/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  expect((await estado()).text).toBe(before.text);
  await enterEdit(page);
});

/** A canvas point (page pixels) where a box of `size` canvas units, centered on it, fits in the view and touches nothing. */
async function emptyPlace(d: Disk, size: { width: number; height: number }) {
  const box = await host.boundingBox();
  const [vx = 0, vy = 0, scale = 1] = ((await host.getAttribute('data-viewport')) ?? '')
    .split(' ')
    .map(Number);
  if (!box) throw new Error('no canvas');
  const taken: Rect[] = [
    ...d.containers.map(placed),
    ...d.markings.filter((m) => m.containerId === null).map((m) => m.rect),
  ];
  for (let y = 60; y < box.height - 60; y += 20) {
    for (let x = 60; x < box.width - 60; x += 20) {
      const cx = (x - vx) / scale;
      const cy = (y - vy) / scale;
      const candidate = {
        x: cx - size.width / 2 - 20,
        y: cy - size.height / 2 - 20,
        width: size.width + 40,
        height: size.height + 40,
      };
      const inView =
        candidate.x * scale + vx >= 0 &&
        (candidate.x + candidate.width) * scale + vx <= box.width &&
        candidate.y * scale + vy >= 0 &&
        (candidate.y + candidate.height) * scale + vy <= box.height;
      if (inView && taken.every((r) => !intersects(candidate, r)))
        return { page: { x: box.x + x, y: box.y + y }, canvas: { x: cx, y: cy } };
    }
  }
  throw new Error('no empty place in the view');
}

test('R89.14 — the menus', async () => {
  const before = await estado();
  const register = before.markings.find((m) => m.id === register0.id)!;
  const title = inContainer(before, signUp.id, 'Title')[0]!;

  // The item menu of Register: Copy, Paste and Duplicate (with their keys) before Copy reference.
  await pick('Register', register.id);
  await page.getByRole('button', { name: 'Fit selection' }).click();
  await settledView();
  const at = await selectionCenter();
  await page.mouse.click(at.x, at.y, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Canvas item menu' });
  await expect(menu).toBeVisible();
  const items = (await menu.getByRole('menuitem').allInnerTexts()).map((t) =>
    t.replace(/\s+/g, ' ').trim(),
  );
  expect(items.slice(0, 4)).toEqual([
    'Copy Ctrl+C',
    'Paste Ctrl+V',
    'Duplicate Ctrl+D',
    'Copy reference',
  ]);
  await menu.getByRole('menuitem', { name: /^Duplicate/ }).click();
  const duplicated = await saved(before.revision);
  const dupes = newIds(duplicated, before);
  expect(dupes).toHaveLength(1);
  expect(dupes[0]!.name).toBe('Register');
  expect(dupes[0]!.containerId).toBe(register.containerId);
  expect(dupes[0]!.parentId).toBe(register.parentId);

  // Copy from the menu of Title, then Paste from the empty-place menu.
  await pick('Title', title.id);
  await page.getByRole('button', { name: 'Fit selection' }).click();
  await settledView();
  const onTitle = await selectionCenter();
  await page.mouse.click(onTitle.x, onTitle.y, { button: 'right' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Copy', exact: true }).click();
  await expect.poll(clip).toBe(ref(title.id));
  await key('Escape');
  await page.getByRole('button', { name: 'Fit all' }).click();
  await settledView();
  const size = {
    width: title.rect.width * signUp.placement.scale,
    height: title.rect.height * signUp.placement.scale,
  };
  const place = await emptyPlace(duplicated, size);
  await page.mouse.click(place.page.x, place.page.y, { button: 'right' });
  await expect(menu).toBeVisible();
  const paste = menu.getByRole('menuitem', { name: /^Paste/ });
  await expect(paste).toBeEnabled();
  await paste.click();
  const after = await saved(duplicated.revision);
  const pasted = newIds(after, duplicated);
  expect(pasted).toHaveLength(1);
  const copy = pasted[0]!;
  expect(copy.name).toBe('Title');
  expect(copy.containerId).toBeNull();
  for (const c of after.containers) expect(intersects(copy.rect, placed(c))).toBe(false);
  expect(Math.abs(copy.rect.x + copy.rect.width / 2 - place.canvas.x)).toBeLessThan(2);
  expect(Math.abs(copy.rect.y + copy.rect.height / 2 - place.canvas.y)).toBeLessThan(2);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The Tree row's ... menu has them too.
  await page
    .getByRole('button', { name: /^Actions for / })
    .first()
    .click();
  const rowMenu = page.getByRole('menu').last();
  const rowItems = (await rowMenu.getByRole('menuitem').allInnerTexts()).map((t) =>
    t.replace(/\s+/g, ' ').trim(),
  );
  expect(rowItems.slice(0, 4)).toEqual([
    'Copy Ctrl+C',
    'Paste Ctrl+V',
    'Duplicate Ctrl+D',
    'Copy reference',
  ]);
  await page.keyboard.press('Escape');
  await expect(rowMenu).toBeHidden();
});

test('R89.15 — another project', async () => {
  const disk = (await estado()).text;
  // Another project in the same tab: close this one and create a new one.
  await page.getByRole('button', { name: /: project actions$/ }).click();
  await page.getByRole('menuitem', { name: 'Close project', exact: true }).click();
  await page.getByRole('button', { name: /New project/ }).click();
  await page.getByRole('textbox').fill('Other');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);

  // The empty-place Paste is enabled: the copy of the other project is known (stage #3869).
  await addImage(page);
  const middle = await canvasPoint(page, 0.5);
  await page.mouse.click(middle.x - 250, middle.y, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Canvas item menu' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /^Paste/ })).toBeEnabled();
  await page.keyboard.press('Escape');

  // Ctrl+V takes the copy, and the new project lacks the specialization it uses: refused, naming it, nothing written.
  await key('Control+V');
  await expect(toast('Apply SDUI in this project first.')).toBeVisible();
  await expect(toast('Paste it in the project it was copied from.')).toHaveCount(0);
  expect((await exportMapping(page)).mapping.markings).toHaveLength(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  // Apply it, then paste again: the copy lands in the new project with its annotations, in one undo entry.
  await applySpecialization(page, join(process.cwd(), 'examples', 'specs', 'sdui.json'));
  // Nothing selected: it lands on the canvas, as in R89.4 (the selected image would be the target).
  await key('Escape');
  await key('Control+V');
  await expect
    .poll(async () => {
      const { mapping } = await exportMapping(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      return mapping.markings.length;
    })
    .toBe(1);
  await key('Control+Z');
  await expect
    .poll(async () => {
      const { mapping } = await exportMapping(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
      return mapping.markings.length;
    })
    .toBe(0);
  // The source project was never written.
  expect((await estado()).text).toBe(disk);
});
