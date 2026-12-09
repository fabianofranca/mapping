import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  readFolderMapping,
  openFolderProject,
  type FolderMapping,
} from './projectFolder';
import { drag, enterEdit, setMode, type Point, type Rect } from './helpers';

// Manual script R12 (docs/TESTING.md, "Canvas marking and containment by geometry") as a
// Playwright run, in the steps that need only the browser. The steps follow in sequence over one
// page on the `espaco` folder the script's setup builds: three containers `A`, `B` and `C`
// (200 × 150, white), `A` and `B` side by side and `C` to the right of `B` after a gap. A step
// reads what the script calls "read the disk" through `readFolderMapping`.

const FOLDER = 'r12-espaco';
/** Margin, in screen px, that Fit all leaves around everything (`FIT_PADDING`). */
const FIT_PADDING = 24;

let page: Page;

test.describe.configure({ mode: 'serial' });

// --- helpers --------------------------------------------------------------------------------

const host = (): Locator => page.locator('.canvas-host');

async function waitSaved(): Promise<void> {
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}

/** The script's "read the disk", once the app has saved. */
async function disk(): Promise<FolderMapping> {
  await waitSaved();
  return readFolderMapping(page, FOLDER);
}

async function fitAll(): Promise<void> {
  const before = Number((await host().getAttribute('data-fits')) ?? 0);
  await page.getByRole('button', { name: 'Fit all' }).click();
  await expect(host()).toHaveAttribute('data-fits', String(before + 1));
}

/** The container named `name` in a disk read. */
function container(m: FolderMapping, name: string) {
  type Named = FolderMapping['containers'][number] & { readonly name: string };
  const found = (m.containers as readonly Named[]).find((c) => c.name === name);
  if (!found) throw new Error(`no container ${name}`);
  return found;
}

/** The marking named `name` in a disk read. */
function marking(m: FolderMapping, name: string) {
  const found = m.markings.find((x) => x.name === name);
  if (!found) throw new Error(`no marking ${name}`);
  return found;
}

/** Where each container is on screen, right after Fit all (the canvas fit, from the disk). */
async function screenRects(): Promise<Map<string, Rect>> {
  const m = await disk();
  const box = await host().boundingBox();
  if (!box) throw new Error('canvas has no size');
  const cs = (
    m.containers as readonly (FolderMapping['containers'][number] & { name: string })[]
  ).map((c) => ({
    name: c.name,
    x: c.placement.x,
    y: c.placement.y,
    width: c.width * c.placement.scale,
    height: c.height * c.placement.scale,
  }));
  const x0 = Math.min(...cs.map((c) => c.x));
  const y0 = Math.min(...cs.map((c) => c.y));
  const x1 = Math.max(...cs.map((c) => c.x + c.width));
  const y1 = Math.max(...cs.map((c) => c.y + c.height));
  const scale = Math.min(
    (box.width - 2 * FIT_PADDING) / (x1 - x0),
    (box.height - 2 * FIT_PADDING) / (y1 - y0),
  );
  const ox = box.x + box.width / 2 - ((x0 + x1) / 2) * scale;
  const oy = box.y + box.height / 2 - ((y0 + y1) / 2) * scale;
  return new Map(
    cs.map((c) => [
      c.name,
      {
        x: ox + c.x * scale,
        y: oy + c.y * scale,
        width: c.width * scale,
        height: c.height * scale,
      },
    ]),
  );
}

const center = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** A point of the container away from its center (where a marking of it may sit). */
const corner = (r: Rect): Point => ({
  x: r.x + r.width * 0.15,
  y: r.y + r.height * 0.15,
});

async function addContainer(name: string): Promise<void> {
  const before = Number((await host().getAttribute('data-images')) ?? 0);
  await page.getByRole('button', { name: 'New container' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByLabel('Preset size').selectOption({ label: 'Custom' });
  await dialog.getByLabel('Width', { exact: true }).fill('200');
  await dialog.getByLabel('Height', { exact: true }).fill('150');
  await dialog.getByLabel('Background color').fill('#FFFFFF');
  await dialog.getByRole('button', { name: 'Create container' }).click();
  await expect(dialog).toBeHidden();
  await expect(host()).toHaveAttribute('data-images', String(before + 1));
}

/**
 * Navigate mode: select the container by a click on a part without a marking, then drag it in two
 * moves (first sideways until it passes its neighbor, then up or down: a container stops when it
 * touches another, so a diagonal drag would stop).
 */
async function moveContainer(name: string, to: Point): Promise<void> {
  await setMode(page, 'Navigate');
  const r = (await screenRects()).get(name) as Rect;
  const from = corner(r);
  await page.mouse.click(from.x, from.y);
  const side = { x: from.x + (to.x - r.x), y: from.y };
  await drag(page, from, side);
  await waitSaved();
  await drag(page, side, { x: side.x, y: from.y + (to.y - r.y) });
  await waitSaved();
}

/** Draws a rectangle in Draw mode between two screen points. */
async function draw(from: Point, to: Point): Promise<void> {
  await setMode(page, 'Draw');
  await drag(page, from, to);
}

/** Names the selected marking through Details (Name field, Enter). */
async function nameSelected(name: string): Promise<void> {
  const field = page.getByRole('region', { name: 'Details' }).getByLabel('Name', {
    exact: true,
  });
  await field.fill(name);
  await field.press('Enter');
}

/** The Tree's rows (names) in order. */
const treeRows = () => page.locator('.tree-label').allInnerTexts();

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  page = await context.newPage();
  await openFolderProject(page, { folder: FOLDER, create: 'espaco' });
  await enterEdit(page);
  for (const name of ['A', 'B', 'C']) await addContainer(name);
  await fitAll();
  // B to the right of A, C to the right of B with a gap of about 150 canvas px between them.
  let rects = await screenRects();
  const a0 = rects.get('A') as Rect;
  await moveContainer('B', { x: a0.x + a0.width + 24, y: a0.y });
  await fitAll();
  rects = await screenRects();
  const b0 = rects.get('B') as Rect;
  await moveContainer('C', { x: b0.x + b0.width + 27, y: b0.y });
  await fitAll();
});

test.afterAll(async () => {
  await page.context().close();
});

// --- R12.1 to R12.7 -------------------------------------------------------------------------

/** Group's rect before R12.5, which R12.6's undo returns to. */
let beforeResize: Rect = { x: 0, y: 0, width: 0, height: 0 };
let group = { id: '', rect: { x: 0, y: 0, width: 0, height: 0 } };

test('R12.1 — a canvas marking drawn around A and B, outside the containers', async () => {
  const r = await screenRects();
  const a = r.get('A') as Rect;
  const b = r.get('B') as Rect;
  const c = r.get('C') as Rect;
  // The rectangle covers A and B and leaves C out.
  const gap = c.x - (b.x + b.width);
  expect(gap).toBeGreaterThan(8);
  await draw(
    { x: Math.min(a.x, b.x) - 6, y: Math.min(a.y, b.y) - 6 },
    {
      x: b.x + b.width + Math.min(6, gap / 2),
      y: Math.max(a.y + a.height, b.y + b.height) + 6,
    },
  );
  await nameSelected('Group');
  await setMode(page, 'Navigate');
  const details = page.getByRole('region', { name: 'Details' });
  await expect(details.locator('.identity-sub')).toHaveText('In Canvas');
  await expect(details.getByLabel('Container', { exact: true })).toHaveCount(0);
  await expect(details.getByLabel('Belongs to')).toHaveCount(0);
  await expect(page.locator('.tree-label', { hasText: /^Canvas$/ })).toBeVisible();
  const rows = await treeRows();
  const at = (n: string) => rows.indexOf(n);
  expect(at('Group')).toBeGreaterThan(at('Canvas'));
  // A and B are Group's members (after it); C is outside Group, at the Canvas root.
  expect(at('A')).toBeGreaterThan(at('Group'));
  expect(at('B')).toBeGreaterThan(at('A'));
});

test('R12.2 — the disk: Group is a canvas marking with integer units, A and B are its members', async () => {
  const m = await disk();
  const g = marking(m, 'Group');
  expect(g.containerId).toBeNull();
  expect(g.floating).toBe(false);
  expect(g.parentId).toBeNull();
  for (const v of Object.values(g.rect)) expect(Number.isInteger(v)).toBe(true);
  expect(container(m, 'A').parentId).toBe(g.id);
  expect(container(m, 'B').parentId).toBe(g.id);
  expect(container(m, 'C').parentId).toBeNull();
  for (const n of ['A', 'B', 'C']) expect(container(m, n).placement.scale).toBe(5);
  expect(Object.keys(g)).not.toContain('members');
  group = { id: g.id, rect: g.rect };
});

test('R12.3 — a container dragged out of Group and back is a member again, in one gesture each', async () => {
  const before = await disk();
  const bBefore = container(before, 'B').placement;
  await setMode(page, 'Navigate');
  const r = (await screenRects()).get('B') as Rect;
  const from = corner(r);
  await page.mouse.click(from.x, from.y);
  const down = r.height * 1.6;
  await drag(page, from, { x: from.x, y: from.y + down });
  const out = await disk();
  expect(container(out, 'B').parentId).toBeNull();
  expect(container(out, 'A').parentId).toBe(group.id);
  const rows = await treeRows();
  expect(rows.indexOf('B')).toBeGreaterThan(rows.indexOf('Canvas'));
  await drag(page, { x: from.x, y: from.y + down }, from);
  const back = await disk();
  expect(container(back, 'B').parentId).toBe(group.id);
  const backRows = await treeRows();
  expect(backRows.indexOf('B')).toBeGreaterThan(backRows.indexOf('A'));
  expect(backRows.indexOf('A')).toBeGreaterThan(backRows.indexOf('Group'));
  expect(container(back, 'B').placement.x).toBe(bBefore.x);
  for (const c of back.containers) {
    for (const v of [c.placement.x, c.placement.y]) {
      expect(String(v).split('.')[1]?.length ?? 0).toBeLessThanOrEqual(6);
    }
  }
});

test('R12.4 — Ball moves from A to B in B pixels and, dropped in the empty, becomes a canvas marking; undo returns it', async () => {
  // Draw Ball (about 60 × 60) inside A, near its top-left, so B's center stays free.
  let rects = await screenRects();
  const a = rects.get('A') as Rect;
  const ballScreen = (60 / 200) * a.width;
  const start = { x: a.x + a.width * 0.1, y: a.y + a.height * 0.1 };
  await draw(start, { x: start.x + ballScreen, y: start.y + ballScreen });
  await nameSelected('Ball');
  await setMode(page, 'Navigate');
  const born = await disk();
  expect(marking(born, 'Ball').containerId).toBe(container(born, 'A').id);
  const size = {
    w: marking(born, 'Ball').rect.width,
    h: marking(born, 'Ball').rect.height,
  };

  // Drag Ball to B (fully inside it, at its center).
  rects = await screenRects();
  const b = rects.get('B') as Rect;
  const ballCenter = { x: start.x + ballScreen / 2, y: start.y + ballScreen / 2 };
  await drag(page, ballCenter, center(b));
  const onB = await disk();
  const ball = marking(onB, 'Ball');
  const bc = container(onB, 'B');
  expect(ball.containerId).toBe(bc.id);
  expect(ball.rect.width).toBe(size.w);
  expect(ball.rect.height).toBe(size.h);
  // Canvas position minus B's placement, divided by its scale, is in the container pixels.
  expect(ball.rect.x).toBeGreaterThan(0);
  expect(ball.rect.x + ball.rect.width).toBeLessThanOrEqual(200);
  const rows = await treeRows();
  expect(rows.indexOf('Ball')).toBeGreaterThan(rows.indexOf('B'));

  // Dropped in the empty (below everything), Ball becomes a canvas marking; Ctrl+Z returns it.
  const empty = { x: b.x + b.width / 2, y: b.y + b.height + 40 };
  await drag(page, center(b), empty);
  const out = await disk();
  const free = marking(out, 'Ball');
  expect(free.containerId).toBeNull();
  expect(free.rect.width).toBe(size.w * 5);
  expect(free.rect.height).toBe(size.h * 5);
  await expect(
    page.getByRole('region', { name: 'Details' }).locator('.identity-sub'),
  ).toHaveText('In Canvas');
  await page.keyboard.press('Control+z');
  const undone = await disk();
  expect(marking(undone, 'Ball').containerId).toBe(bc.id);
});

/** The screen rect of a canvas-space rect, from where the containers sit after Fit all. */
async function canvasToScreen(rect: Rect): Promise<Rect> {
  const m = await disk();
  const a = container(m, 'A');
  const screen = (await screenRects()).get('A') as Rect;
  const scale = screen.width / (a.width * a.placement.scale);
  return {
    x: screen.x + (rect.x - a.placement.x) * scale,
    y: screen.y + (rect.y - a.placement.y) * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

test('R12.5 — resizing Group over C makes C its member, with Group reaching C', async () => {
  const before = await disk();
  const g = marking(before, 'Group');
  await page.locator('.tree-label', { hasText: /^Group$/ }).click();
  const gs = await canvasToScreen(g.rect);
  const c = (await screenRects()).get('C') as Rect;
  // The corner handle closest to C (bottom right), dragged until Group covers the whole C.
  const handle = { x: gs.x + gs.width, y: gs.y + gs.height };
  await drag(page, handle, { x: c.x + c.width + 3, y: c.y + c.height + 3 });
  const after = await disk();
  const group2 = marking(after, 'Group');
  const cc = container(after, 'C');
  expect(cc.parentId).toBe(group2.id);
  expect(container(after, 'A').parentId).toBe(group2.id);
  expect(container(after, 'B').parentId).toBe(group2.id);
  // Group's border reaches C's: placement plus size × scale.
  expect(group2.rect.x + group2.rect.width).toBeGreaterThanOrEqual(
    cc.placement.x + cc.width * cc.placement.scale,
  );
  expect(group2.rect.y + group2.rect.height).toBeGreaterThanOrEqual(
    cc.placement.y + cc.height * cc.placement.scale,
  );
  const rows = await treeRows();
  expect(rows.indexOf('C')).toBeGreaterThan(rows.indexOf('Group'));
  group = { id: group2.id, rect: group2.rect };
  beforeResize = g.rect;
});

test('R12.6 — one Ctrl+Z undoes the resize and the absorption together; Redo brings both back', async () => {
  const before = beforeResize;
  await page.keyboard.press('Control+z');
  const undone = await disk();
  expect(container(undone, 'C').parentId).toBeNull();
  expect(marking(undone, 'Group').rect).toEqual(before);
  await page.keyboard.press('Control+Shift+z');
  const redone = await disk();
  expect(container(redone, 'C').parentId).toBe(group.id);
});

test('R12.7 — deleting Group (after the confirmation) keeps the three containers and Ball', async () => {
  await page.locator('.tree-label', { hasText: /^Group$/ }).click();
  await page.keyboard.press('Delete');
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('3 container(s) inside it stay on the canvas.');
  await dialog.getByRole('button', { name: /^Delete/ }).click();
  const m = await disk();
  expect(m.markings.some((x) => x.name === 'Group')).toBe(false);
  for (const n of ['A', 'B', 'C']) expect(container(m, n).parentId).toBeNull();
  expect(marking(m, 'Ball').containerId).toBe(container(m, 'B').id);
  const rows = await treeRows();
  expect(rows).not.toContain('Group');
  expect(rows).toEqual(expect.arrayContaining(['A', 'B', 'C', 'Ball']));
});
