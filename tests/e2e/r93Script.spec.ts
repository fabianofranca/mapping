import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import {
  filesFromZip,
  openFolderProject,
  readFolderMapping,
  readFolderText,
} from './projectFolder';

// Manual script R93 (docs/TESTING.md, "The Table window") as a Playwright run. The steps follow in
// sequence over one page: each says the state it needs and the previous one leaves it. R93.16 and
// R93.17 are visual passes and have no test here.

const FOLDER = 'r93-full';
const WIDTHS_KEY = 'mapping.tableColumns';

let context: BrowserContext;
let page: Page;
/** The ids of the `Navigation` and `Form` annotations of `full-example`. */
const NAVIGATION_ANNOTATION = 'c151d51b-4afb-4147-8a05-b6f22a7a434b';
const FORM_ANNOTATION = '87c0cdec-b2fb-4c1d-aef6-dfc2f319b714';
const EMAIL_ROW = 'b4e15dbd-07a0-4e31-892d-8bbb66da9f7c';
const ROW_2 = 'd3ec78de-a84f-4dcb-9e99-4a3d32ee322e';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  page = await context.newPage();
  await openFolderProject(page, {
    folder: FOLDER,
    files: await filesFromZip('examples/full-example.zip'),
  });
});

test.afterAll(async () => {
  await context.close();
});

// --- helpers --------------------------------------------------------------------------------

const win = () => page.locator('[data-window="table"]');
const details = () => page.getByRole('region', { name: 'Details' });
const summary = () => details().locator('.table-summary');

/** `estado` of the script: the rows of a table field on disk, as `{column: value}` without `_id`. */
async function rowsOnDisk(
  annotationId: string,
  key: string,
): Promise<Record<string, unknown>[]> {
  const mapping = await readFolderMapping(page, FOLDER);
  const values = mapping.annotations.find((a) => a.id === annotationId)?.values;
  const rows = (values?.[key] ?? []) as Record<string, unknown>[];
  return rows.map(({ _id, ...rest }) => {
    void _id;
    return rest;
  });
}

const labelsOnDisk = async () =>
  (await rowsOnDisk(NAVIGATION_ANNOTATION, 'items')).map((r) => r['label']);

const mappingText = () => readFolderText(page, FOLDER, 'mapping.json');

async function waitSaved(): Promise<void> {
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}

async function selectInTree(name: string): Promise<void> {
  await page
    .locator('.tree-label', { hasText: new RegExp(`^${name}$`) })
    .first()
    .click();
}

/** Opens the Table window from the strip when it is closed. */
async function openTable(): Promise<Locator> {
  if (!(await win().isVisible()))
    await page.locator('[data-strip-window="table"]').click();
  await expect(win()).toBeVisible();
  return win();
}

const separator = (column: string) =>
  win().getByRole('separator', { name: `Width of column ${column}`, exact: true });

/** The box of the header cell that holds the separator (the column's width, as the script reads it). */
const columnWidth = (column: string) =>
  separator(column).evaluate((el) => el.parentElement!.getBoundingClientRect().width);

const savedWidths = () =>
  page.evaluate(([key]) => localStorage.getItem(key!), [WIDTHS_KEY] as const);

/** The window's label cells, in row order. */
const windowLabels = () =>
  win()
    .locator('[data-row-id] input[aria-label^="Label ("]')
    .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));

const undoButton = () => page.getByRole('button', { name: 'Undo', exact: true });

/** Presses Ctrl+Z with the focus outside any text field (a click on the Details title). */
async function undoOnce(): Promise<void> {
  await page.locator('.tool-window-right .tool-window-head').first().click();
  await page.keyboard.press('Control+z');
}

/** Opens the folder project again after a reload and chooses Edit. */
async function reopenEditing(): Promise<void> {
  await page.reload();
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
}

// --- steps ----------------------------------------------------------------------------------

let hashAfterOpen = '';

test('R93.1 — the Details summary of a table field has no cell editor', async () => {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await waitSaved();
  hashAfterOpen = await mappingText();
  const rowsBefore = await rowsOnDisk(NAVIGATION_ANNOTATION, 'items');
  expect(rowsBefore).toHaveLength(3);
  if (!(await details().isVisible())) await page.keyboard.press('Control+Shift+3');
  await expect(details()).toBeVisible();
  await selectInTree('Navigation');
  await expect(summary()).toBeVisible();
  await expect(summary()).toContainText('Items');
  await expect(summary()).toContainText('3 rows');
  for (const name of ['Row 1', 'Row 2', 'Row 3']) {
    await expect(
      summary().getByRole('button', { name: `Open row ${name} in the Table window` }),
    ).toHaveText(name);
  }
  await expect(summary().locator('li button')).toHaveCount(3);
  await expect(details().getByRole('button', { name: 'Edit table' })).toBeVisible();
  await expect(summary().locator('input, select, textarea')).toHaveCount(0);
  await expect(details().getByRole('button', { name: '+ Row' })).toHaveCount(0);
  await expect(win()).toHaveCount(0);
  expect(await mappingText()).toBe(hashAfterOpen);
});

let hashAfterEdit = '';

test('R93.2 — Edit table opens the window and an edit redraws the canvas', async () => {
  const canvas = page.locator('.canvas-area canvas').first();
  await details().getByRole('button', { name: 'Edit table' }).click();
  await expect(win()).toBeVisible();
  // The window is at the bottom, full width, with the canvas above it.
  const center = (await page.locator('.editor-center').boundingBox())!;
  const box = (await win().boundingBox())!;
  const area = (await page.locator('.editor-center > .canvas-area').boundingBox())!;
  expect(Math.abs(box.width - center.width)).toBeLessThanOrEqual(2);
  expect(box.y).toBeGreaterThanOrEqual(area.y + area.height - 2);
  expect(box.y + box.height).toBeGreaterThan(center.y + center.height - 4);
  await expect(win().getByRole('navigation', { name: 'Path' })).toHaveText(
    'Navigation›Items',
  );
  const headers = win().getByRole('columnheader');
  await expect(headers.filter({ hasText: /^Label/ })).toHaveCount(1);
  await expect(headers.filter({ hasText: /^Icon$/ })).toHaveCount(1);
  await expect(headers.filter({ hasText: /^Selected$/ })).toHaveCount(1);
  // `selected` is a select (not a segmented control) showing false, false and true.
  const selects = win().locator('select[aria-label^="Selected ("]');
  await expect(selects).toHaveCount(3);
  expect(
    await selects.evaluateAll((els) => els.map((el) => (el as HTMLSelectElement).value)),
  ).toEqual(['false', 'false', 'true']);
  await expect(
    win().locator('[role="radiogroup"], [role="tablist"] [data-cell-value]'),
  ).toHaveCount(0);

  await expect(undoButton()).toBeDisabled();
  const before = await canvas.screenshot();
  const cell = win().getByLabel('Label (Row 1)');
  await expect(cell).toHaveValue('Home');
  await cell.click();
  await cell.fill('Start');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await canvas.screenshot()).equals(before), { timeout: 5000 })
    .toBe(false);
  await waitSaved();
  await expect.poll(labelsOnDisk).toEqual(['Start', 'Search', 'Profile']);
  await expect(undoButton()).toBeEnabled();

  await undoOnce();
  await expect(win().getByLabel('Label (Row 1)')).toHaveValue('Home');
  await expect
    .poll(async () => (await canvas.screenshot()).equals(before), { timeout: 5000 })
    .toBe(true);
  await expect(undoButton()).toBeDisabled();
  await expect.poll(labelsOnDisk).toEqual(['Home', 'Search', 'Profile']);
  hashAfterEdit = await mappingText();
});

let width0 = 0;

test('R93.3 — dragging a column separator resizes the column', async () => {
  width0 = await columnWidth('Label');
  const others = await Promise.all(
    ['Icon', 'Icon description', 'Selected'].map(columnWidth),
  );
  const handle = separator('Label');
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y, { steps: 4 });
  await page.mouse.move(x + 80, y, { steps: 4 });
  await page.mouse.up();
  const width = await columnWidth('Label');
  expect(Math.abs(width - (width0 + 80))).toBeLessThanOrEqual(2);
  // The other columns keep their widths (the grid grows instead).
  expect(
    await Promise.all(['Icon', 'Icon description', 'Selected'].map(columnWidth)),
  ).toEqual(others);
  expect(Number(await handle.getAttribute('aria-valuenow'))).toBe(Math.round(width));
  const stored = JSON.parse((await savedWidths())!) as {
    v: number;
    widths: Record<string, number>;
  };
  expect(stored.v).toBe(1);
  const key = Object.keys(stored.widths).find((k) => k.endsWith('/label'));
  expect(key).toBeDefined();
  expect(stored.widths[key!]).toBe(Math.round(width));
  // A width is UI state: nothing was written.
  expect(await mappingText()).toBe(hashAfterEdit);
});

test('R93.4 — double-clicking the separator fits the column to its content', async () => {
  const dragged = await columnWidth('Label');
  await separator('Label').dblclick();
  await expect.poll(() => columnWidth('Label')).toBeLessThan(dragged - 70);
  const fitted = await columnWidth('Label');
  expect(Math.abs(dragged - fitted - 80)).toBeLessThanOrEqual(2);
  expect(Math.abs(fitted - width0)).toBeLessThanOrEqual(2);
  const stored = JSON.parse((await savedWidths())!) as { widths: Record<string, number> };
  const key = Object.keys(stored.widths).find((k) => k.endsWith('/label'));
  expect(stored.widths[key!]).toBe(Math.round(fitted));
});

let lastWidth = 0;

test('R93.5 — the arrow keys resize the column within 64 and 640 px', async () => {
  const handle = separator('Label');
  await handle.focus();
  const w1 = await columnWidth('Label');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => columnWidth('Label')).toBe(w1 + 48);
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => columnWidth('Label')).toBe(w1 + 112);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => columnWidth('Label')).toBe(w1 + 96);
  for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => columnWidth('Label')).toBe(64);
  expect(await handle.getAttribute('aria-valuemin')).toBe('64');
  for (let i = 0; i < 15; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => columnWidth('Label')).toBe(640);
  expect(await handle.getAttribute('aria-valuemax')).toBe('640');
  lastWidth = await columnWidth('Label');
});

test('R93.6 — the width survives a reload and never reaches the project', async () => {
  const stored = await savedWidths();
  await reopenEditing();
  await selectInTree('Navigation');
  await openTable();
  await expect.poll(() => columnWidth('Label')).toBe(lastWidth);
  expect(await savedWidths()).toBe(stored);
  expect(JSON.parse(stored!).widths).toBeDefined();
  expect(await mappingText()).toBe(hashAfterEdit);
});

test('R93.7 — a column with no saved width starts from its content', async () => {
  await page.evaluate((key) => localStorage.removeItem(key), WIDTHS_KEY);
  await reopenEditing();
  await selectInTree('Form');
  await details().getByRole('button', { name: 'Edit table' }).click();
  await expect(win().getByRole('navigation', { name: 'Path' })).toHaveText(
    'Form›attributes',
  );
  const required = await columnWidth('required');
  const example = await columnWidth('example');
  expect(required).toBeLessThan(example);
  // Neither is a flat `1fr` share: the widths differ and the columns are not equal.
  expect(Math.abs(example - required)).toBeGreaterThan(8);
  // Nothing is cut without an ellipsis: a text wider than its cell ends in one.
  const cutWithoutEllipsis = await win().evaluate((el) =>
    [
      ...el.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        '[data-cell-value] input, [data-cell-value] select',
      ),
    ]
      .filter(
        (c) =>
          c.scrollWidth > c.clientWidth &&
          getComputedStyle(c).textOverflow !== 'ellipsis',
      )
      .map((c) => c.getAttribute('aria-label')),
  );
  expect(cutWithoutEllipsis).toEqual([]);
  const stored = await savedWidths();
  expect(
    stored === null || Object.keys(JSON.parse(stored).widths ?? {}).length === 0,
  ).toBe(true);
});

test('R93.8 — Follow selection moves the window with the selection', async () => {
  const follow = win().getByRole('button', { name: 'Follow selection' });
  const path = win().getByRole('navigation', { name: 'Path' });
  await selectInTree('Navigation');
  await expect(path).toHaveText('Navigation›Items');
  await selectInTree('Form');
  await expect(path).toHaveText('Form›attributes');
  await expect(win().locator(`[data-row-id="${EMAIL_ROW}"]`)).toBeVisible();
  await selectInTree('Navigation');
  await expect(path).toHaveText('Navigation›Items');
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
  await selectInTree('Form');
  await expect(path).toHaveText('Navigation›Items');
  await expect(win().locator(`[data-row-id="${EMAIL_ROW}"]`)).toHaveCount(0);
  await selectInTree('Navigation');
  await expect(path).toHaveText('Navigation›Items');
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  // On again: the window follows from the next selection.
  await selectInTree('Form');
  await expect(path).toHaveText('Form›attributes');
  await selectInTree('Navigation');
  await expect(path).toHaveText('Navigation›Items');
});

test('R93.9 — a row name in the summary opens the window at that row', async () => {
  await page.locator('[data-strip-window="table"]').click();
  await expect(win()).toHaveCount(0);
  await summary()
    .getByRole('button', { name: 'Open row Row 2 in the Table window' })
    .click();
  await expect(win()).toBeVisible();
  await expect(win().getByRole('navigation', { name: 'Path' })).toHaveText(
    'Navigation›Items',
  );
  const row = win().locator(`[data-row-id="${ROW_2}"]`);
  await expect(row).toHaveAttribute('aria-selected', 'true');
  await expect(win().locator('[data-row-id][aria-selected="true"]')).toHaveCount(1);
  const focus = await page.evaluate(
    () =>
      document.activeElement?.closest('[data-focus]')?.getAttribute('data-focus') ?? null,
  );
  expect(focus).toBe(`items:${ROW_2}:label`);
  // The rest of the window is as in R93.2: three rows, `selected` a select.
  await expect(win().locator('select[aria-label^="Selected ("]')).toHaveCount(3);
  await expect(win().getByLabel('Label (Row 2)')).toBeFocused();
});

test('R93.10 — Alt+Enter adds a row and dragging a row is one undo entry', async () => {
  await page.keyboard.press('Alt+Enter');
  await expect(win().locator('[data-row-id]')).toHaveCount(4);
  await expect(win().getByLabel('Label (Row 4)')).toBeFocused();
  await page.keyboard.type('Cart');
  await page.keyboard.press('Enter');
  await expect(summary()).toContainText('4 rows');
  await waitSaved();
  await expect.poll(labelsOnDisk).toEqual(['Home', 'Search', 'Profile', 'Cart']);
  const revision = (await readFolderMapping(page, FOLDER)).revision;

  const grip = win().getByRole('button', { name: 'Move row Row 4' });
  const first = win().locator('[data-row-id]').first();
  const g = (await grip.boundingBox())!;
  const f = (await first.boundingBox())!;
  const x = g.x + g.width / 2;
  await page.mouse.move(x, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, g.y - 10, { steps: 4 });
  await page.mouse.move(x, f.y + 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(windowLabels).toEqual(['Cart', 'Home', 'Search', 'Profile']);
  await expect.poll(labelsOnDisk).toEqual(['Cart', 'Home', 'Search', 'Profile']);
  await waitSaved();
  // One write for the whole gesture.
  expect((await readFolderMapping(page, FOLDER)).revision).toBe(revision + 1);

  await expect(undoButton()).toBeEnabled();
  await undoOnce();
  await expect.poll(labelsOnDisk).toEqual(['Home', 'Search', 'Profile', 'Cart']);
  await expect.poll(windowLabels).toEqual(['Home', 'Search', 'Profile', 'Cart']);
  await expect(summary()).toContainText('4 rows');
});

async function setIdentity(): Promise<void> {
  await page.keyboard.press('Control+,');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Cloud Test');
  await dialog.getByLabel('Email', { exact: true }).fill('test@example.com');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

test('R93.11 — the row menu moves, copies, comments and removes a row', async () => {
  await setIdentity();
  const cart = await rowsOnDisk(NAVIGATION_ANNOTATION, 'items');
  const cartId = (
    (await readFolderMapping(page, FOLDER)).annotations.find(
      (a) => a.id === NAVIGATION_ANNOTATION,
    )!.values!['items'] as { _id: string }[]
  )[3]!._id;
  expect(cart[3]!['label']).toBe('Cart');

  const menuButton = win().getByRole('button', { name: 'Actions for row Row 4' });
  await menuButton.click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Move row up',
    'Move row down',
    'Remove row',
    'Copy reference',
    'Cite in the conversation',
    'Comment',
  ]);
  const cite = menu.getByRole('menuitem', { name: 'Cite in the conversation' });
  await expect(cite).toBeDisabled();
  await expect(cite).toHaveAttribute('title', 'Open a conversation to cite');
  await expect(menu.getByRole('menuitem', { name: 'Move row down' })).toBeDisabled();
  await menu.getByRole('menuitem', { name: 'Move row up' }).click();
  await expect.poll(windowLabels).toEqual(['Home', 'Search', 'Cart', 'Profile']);
  await expect.poll(labelsOnDisk).toEqual(['Home', 'Search', 'Cart', 'Profile']);
  // After the move the row is the third: Row 3.
  await win().getByRole('button', { name: 'Actions for row Row 3' }).click();
  await page.getByRole('menuitem', { name: 'Move row down' }).click();
  await expect.poll(windowLabels).toEqual(['Home', 'Search', 'Profile', 'Cart']);
  await expect.poll(labelsOnDisk).toEqual(['Home', 'Search', 'Profile', 'Cart']);
  // Each move is one undo entry: two undos, then two redos.
  await undoOnce();
  await expect.poll(windowLabels).toEqual(['Home', 'Search', 'Cart', 'Profile']);
  await undoOnce();
  await expect.poll(windowLabels).toEqual(['Home', 'Search', 'Profile', 'Cart']);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(windowLabels).toEqual(['Home', 'Search', 'Cart', 'Profile']);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(windowLabels).toEqual(['Home', 'Search', 'Profile', 'Cart']);
  await waitSaved();

  await menuButton.click();
  await page.getByRole('menuitem', { name: 'Copy reference' }).click();
  const annotationCode = NAVIGATION_ANNOTATION.slice(0, 8);
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toMatch(
      new RegExp(`^mapping://[^/]+/a/${annotationCode}/f/items/r/${cartId.slice(0, 8)}$`),
    );

  await menuButton.click();
  await expect(
    page.getByRole('menuitem', { name: 'Cite in the conversation' }),
  ).toBeDisabled();
  await page.getByRole('menuitem', { name: 'Comment' }).click();
  const conversation = page.locator('[data-window="conversation"]');
  await expect(conversation).toBeVisible();
  // The window names the row (`on <container> › <field> › <row>`; the Cart row is the 4th, so `#4`).
  await expect(conversation.locator('.conversation-anchor')).toHaveText(
    'on Navigation bar › Items › #4',
  );
  await expect(
    conversation.getByRole('textbox', { name: 'Comment as Cloud Test' }),
  ).toBeVisible();
  await conversation
    .getByRole('button', { name: 'Close the Conversation window' })
    .click();
  await expect(conversation).toHaveCount(0);

  // Remove row: the Cart row leaves the table; a confirmation appears only when something refers
  // to it (nothing does here, so a dialog would be a failure of the expectation below).
  expect(await labelsOnDisk()).toEqual(['Home', 'Search', 'Profile', 'Cart']);
  await menuButton.click();
  await page.getByRole('menuitem', { name: 'Remove row' }).click();
  const confirm = page.getByRole('dialog');
  if (await confirm.isVisible())
    await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(labelsOnDisk).toEqual(['Home', 'Search', 'Profile']);
  await expect.poll(windowLabels).toEqual(['Home', 'Search', 'Profile']);
  await undoOnce();
  await expect.poll(labelsOnDisk).toEqual(['Home', 'Search', 'Profile', 'Cart']);
  await expect.poll(windowLabels).toEqual(['Home', 'Search', 'Profile', 'Cart']);
});

test('R93.12 — a pending item links to the cell', async () => {
  await selectInTree('Form');
  await details().getByRole('button', { name: 'Edit table' }).click();
  await openTable();
  await win().getByRole('button', { name: '+ Row' }).click();
  await expect(win().locator('[data-row-id]')).toHaveCount(2);
  const attributes = async () =>
    ((await readFolderMapping(page, FOLDER)).annotations.find(
      (a) => a.id === FORM_ANNOTATION,
    )!.values!['attributes'] ?? []) as { _id: string; name?: string }[];
  await expect.poll(async () => (await attributes()).length).toBe(2);
  const rowId = (await attributes())[1]!._id;
  expect((await attributes())[1]!.name ?? '').toBe('');
  // The Details show the pending item and the warning beside Row 2 in the summary.
  const issue = details().getByRole('button', {
    name: 'Class · Contact · attributes, row 2, name — required and empty',
  });
  await expect(issue).toBeVisible();
  await expect(
    summary().locator(`li[data-row-id="${rowId}"] .table-summary-warning`),
  ).toBeVisible();
  // Closes the window and moves the focus away: the link must bring both back.
  await page.locator('[data-strip-window="table"]').click();
  await expect(win()).toHaveCount(0);
  await issue.click();
  await expect(win()).toBeVisible();
  await expect(win().locator(`[data-row-id="${rowId}"]`)).toBeVisible();
  const focus = await page.evaluate(
    () =>
      document.activeElement?.closest('[data-focus]')?.getAttribute('data-focus') ?? null,
  );
  expect(focus).toBe(`attributes:${rowId}:name`);
  await expect(win().getByLabel('name (Row 2)')).toBeFocused();
  expect(
    await page.evaluate(() => document.activeElement?.getAttribute('role')),
  ).not.toBe('tab');
  // Ctrl+Z until Undo is disabled: attributes is as it was.
  for (let i = 0; i < 20 && (await undoButton().isEnabled()); i++) await undoOnce();
  await expect(undoButton()).toBeDisabled();
  await expect.poll(async () => (await attributes()).length).toBe(1);
});

test('R93.13 — Maximize and Restore height, and the strip icon toggles the window', async () => {
  await selectInTree('Navigation');
  await openTable();
  const strip = page.locator('[data-strip-window="table"]');
  const host = page.locator('.canvas-host');
  const center = page.locator('.editor-center');
  const before = (await win().boundingBox())!.height;
  await win().getByRole('button', { name: 'Maximize' }).click();
  await expect(center).toHaveClass(/is-bottom-maximized/);
  await expect(win().getByRole('button', { name: 'Restore height' })).toBeVisible();
  await expect(win().getByRole('button', { name: 'Maximize' })).toHaveCount(0);
  await expect
    .poll(async () => (await win().boundingBox())!.height)
    .toBeGreaterThan(before);
  expect((await host.boundingBox())!.height).toBeGreaterThanOrEqual(160);
  // The window takes the rest of the center.
  const centerBox = (await center.boundingBox())!;
  const winBox = (await win().boundingBox())!;
  const hostBox = (await host.boundingBox())!;
  expect(winBox.y + winBox.height).toBeGreaterThan(centerBox.y + centerBox.height - 4);
  expect(hostBox.height + winBox.height).toBeLessThanOrEqual(centerBox.height + 2);
  expect(hostBox.height + winBox.height).toBeGreaterThan(centerBox.height - 80);

  // After a reload the maximized state is kept (it is in `mapping.toolWindows`).
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('mapping.toolWindows')!).tableMaximized,
    ),
  ).toBe(true);
  await reopenEditing();
  await selectInTree('Navigation');
  await openTable();
  await expect(center).toHaveClass(/is-bottom-maximized/);
  await expect(win().getByRole('button', { name: 'Restore height' })).toBeVisible();

  await win().getByRole('button', { name: 'Restore height' }).click();
  await expect(center).not.toHaveClass(/is-bottom-maximized/);
  await expect(win().getByRole('button', { name: 'Maximize' })).toBeVisible();
  await expect
    .poll(async () => Math.abs((await win().boundingBox())!.height - before))
    .toBeLessThanOrEqual(2);

  await expect(strip).toHaveAttribute('aria-pressed', 'true');
  await strip.click();
  await expect(win()).toHaveCount(0);
  await expect(strip).toHaveAttribute('aria-pressed', 'false');
  await strip.click();
  await expect(win()).toBeVisible();
  await expect(strip).toHaveAttribute('aria-pressed', 'true');
});

test('R93.14 — several tables share one pane and scroll inside it', async () => {
  const kotlin = await context.newPage();
  await openFolderProject(kotlin, {
    folder: 'r93-kotlin',
    files: await filesFromZip('examples/suggestions-kotlin.zip'),
  });
  await kotlin
    .locator('.tree-label', { hasText: /^Data class( · .*)?$/ })
    .first()
    .click();
  await expect(kotlin.getByRole('region', { name: 'Details' })).toContainText('User');
  const w = kotlin.locator('[data-window="table"]');
  if (!(await w.isVisible())) await kotlin.locator('[data-strip-window="table"]').click();
  await expect(w).toBeVisible();
  const tabs = w.locator('.table-pane-tabs').getByRole('tab');
  await expect(tabs).toHaveText(['Supertypes', 'Properties', 'Functions']);
  for (const [i, name] of ['Supertypes', 'Properties', 'Functions'].entries()) {
    await tabs.nth(i).click();
    await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
    await expect(w.getByRole('navigation', { name: 'Path' })).toContainText(name);
  }
  await tabs.nth(1).click();
  const grid = w.getByRole('table', { name: 'Properties' });
  await expect(grid).toBeVisible();
  // Ten value columns (the # column and the two end columns have no resize handle).
  await expect(w.getByRole('separator', { name: /^Width of column / })).toHaveCount(10);
  const scroller = w.locator('.table-pane-body');
  // The pane scrolls sideways; the window itself does not scroll as a whole.
  const widths = await scroller.evaluate((el) => ({
    scroll: el.scrollWidth,
    client: el.clientWidth,
  }));
  expect(widths.scroll).toBeGreaterThan(widths.client);
  const outer = await w.locator('.tool-window-body').evaluate((el) => ({
    sw: el.scrollWidth,
    cw: el.clientWidth,
    sh: el.scrollHeight,
    ch: el.clientHeight,
  }));
  expect(outer.sw).toBeLessThanOrEqual(outer.cw);
  expect(outer.sh).toBeLessThanOrEqual(outer.ch);

  // Adds rows until the pane scrolls well past the header's height.
  for (let i = 0; i < 40; i++) {
    const tall = await scroller.evaluate((el) => el.scrollHeight > el.clientHeight + 120);
    if (tall) break;
    await w.getByRole('button', { name: '+ Row' }).click();
  }
  expect(await scroller.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect(await scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const head = grid.locator('.grid-head');
  const paneTop = (await scroller.boundingBox())!.y;
  await expect
    .poll(async () => Math.abs((await head.boundingBox())!.y - paneTop))
    .toBeLessThanOrEqual(1);
  // The rows scroll under the header: the first row is above the header's top edge.
  const headBox = (await head.boundingBox())!;
  const firstRow = (await grid.locator('[data-row-id]').first().boundingBox())!;
  expect(firstRow.y + firstRow.height).toBeLessThanOrEqual(
    headBox.y + headBox.height + 1,
  );
  // Scrolling sideways moves the header with the columns.
  const nameHead = grid.getByRole('columnheader', { name: /^Name/ });
  const x0 = (await nameHead.boundingBox())!.x;
  await scroller.evaluate((el) => {
    el.scrollLeft = 150;
  });
  await expect
    .poll(async () => x0 - (await nameHead.boundingBox())!.x)
    .toBeGreaterThan(100);
  expect(await scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
  const cellX = (await grid
    .locator('[data-row-id]')
    .last()
    .getByRole('cell')
    .nth(2)
    .boundingBox())!.x;
  const headX = (await nameHead.boundingBox())!.x;
  expect(Math.abs(cellX - headX)).toBeLessThanOrEqual(2);

  // Undo what was added.
  const undo = kotlin.getByRole('button', { name: 'Undo', exact: true });
  for (let i = 0; i < 60 && (await undo.isEnabled()); i++) {
    await kotlin.locator('.tool-window-right .tool-window-head').first().click();
    await kotlin.keyboard.press('Control+z');
  }
  await expect(undo).toBeDisabled();
  await kotlin.close();
});

test('R93.15 — View edits content and a newer schema opens read-only', async () => {
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.getByRole('button', { name: 'View', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await selectInTree('Navigation');
  await openTable();
  const cell = win().getByLabel('Label (Row 1)');
  await expect(cell).toBeEnabled();
  await expect(win().getByRole('button', { name: '+ Row' })).toBeEnabled();
  await expect(
    win().locator('[data-cell-value] :is(input, select):disabled'),
  ).toHaveCount(0);
  await cell.click();
  await cell.fill('Viewed');
  await page.keyboard.press('Enter');
  await waitSaved();
  await expect.poll(labelsOnDisk).toEqual(['Viewed', 'Search', 'Profile']);
  await undoOnce();
  await expect.poll(labelsOnDisk).toEqual(['Home', 'Search', 'Profile']);

  // `W93/ro`: a copy of the project with `schemaVersion` raised to 99.
  const files = new Map<string, Uint8Array | string>(
    await filesFromZip('examples/full-example.zip'),
  );
  const mapping = JSON.parse(
    Buffer.from(files.get('mapping.json') as Uint8Array).toString('utf8'),
  ) as {
    schemaVersion: number;
  };
  mapping.schemaVersion = 99;
  files.set('mapping.json', JSON.stringify(mapping, null, 2));
  const ro = await context.newPage();
  await openFolderProject(ro, { folder: 'r93-ro', files });
  await expect(
    ro.getByText(
      'This file was made by a newer version of the app and is open read-only.',
    ),
  ).toBeVisible();
  await ro
    .locator('.tree-label', { hasText: /^Navigation$/ })
    .first()
    .click();
  const roWin = ro.locator('[data-window="table"]');
  if (!(await roWin.isVisible())) await ro.locator('[data-strip-window="table"]').click();
  await expect(roWin).toBeVisible();
  // The window still shows the rows, every cell and **+ Row** are disabled.
  await expect(roWin.locator('[data-row-id]')).toHaveCount(3);
  await expect(roWin.getByLabel('Label (Row 1)')).toHaveValue('Home');
  const cells = roWin.locator('[data-cell-value] :is(input, select)');
  expect(await cells.count()).toBeGreaterThanOrEqual(9);
  expect(
    await cells.evaluateAll((els) =>
      els.every((el) => (el as HTMLInputElement).disabled),
    ),
  ).toBe(true);
  await expect(roWin.getByRole('button', { name: '+ Row' })).toBeDisabled();
  // The row actions: move and remove are disabled in the row menu.
  await roWin.getByRole('button', { name: 'Actions for row Row 2' }).click();
  for (const name of ['Move row up', 'Move row down', 'Remove row'])
    await expect(ro.getByRole('menuitem', { name })).toBeDisabled();
  await ro.keyboard.press('Escape');
  await ro.close();
});
