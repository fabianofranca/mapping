import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { createProject, projectAction } from './helpers';

// CP6 (#3307, decision 16 of #3300): the preview draws in a mode of the library on that mode's
// surface, whatever the app theme; the Mode menu switches it.
// CP5 (#3306, decisions 14 and 15 of #3300): each Catalog image covers the whole drawn area
// (shadows, outer strokes, unclipped children), fits its frame without a scroll at 1280 and at
// the 900 px minimum window, and View at 100% shows it at its real size.

const FIXTURE = join(process.cwd(), 'tests', 'fixtures', 'catalog-preview');

const sizes = [
  { width: 1280, height: 800 },
  { width: 900, height: 720 },
];

async function fixtureZip(): Promise<Buffer> {
  const zip = new JSZip();
  const walk = (path: string): void => {
    for (const entry of readdirSync(join(FIXTURE, path), { withFileTypes: true })) {
      const rel = path === '' ? entry.name : `${path}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else zip.file(rel, readFileSync(join(FIXTURE, rel)));
    }
  };
  walk('');
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function openLibrary(
  page: Page,
  file: { name: string; buffer: Buffer },
  library: string,
): Promise<void> {
  await createProject(page, 'Preview');
  await projectAction(page, 'Specializations');
  await page
    .locator('input[type=file][accept=".zip,application/zip"]')
    .setInputFiles({ name: file.name, mimeType: 'application/zip', buffer: file.buffer });
  const confirm = page.getByRole('button', { name: 'Apply', exact: true });
  await expect(confirm).toBeEnabled({ timeout: 30_000 });
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'applied' })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Components' }).click();
  await page.getByLabel('Library').selectOption({ label: library });
}

async function openMaterial3(page: Page): Promise<void> {
  await openLibrary(
    page,
    {
      name: 'material3-compose.zip',
      buffer: readFileSync('examples/material3-compose.zip'),
    },
    'Material 3 (Compose)',
  );
}

async function openType(page: Page, id: string, name: string) {
  await page.locator(`button[data-type-id="${id}"]`).click();
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog).toBeVisible();
  // Every gallery image is drawn before the measures.
  await expect(dialog.locator('.catalog-gallery-item img').first()).toBeVisible();
  return dialog;
}

for (const size of sizes) {
  test(`Top app bar: no frame scrolls and each image fits (${size.width}×${size.height})`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize(size);
    await openMaterial3(page);
    const dialog = await openType(page, 'top-app-bar', 'Top app bar');
    const frames = await dialog
      .locator('.catalog-gallery-item .catalog-image-frame')
      .evaluateAll((els) =>
        els.map((frame) => {
          const img = frame.querySelector('img');
          const f = frame.getBoundingClientRect();
          const i = img?.getBoundingClientRect();
          return {
            scrollsX: frame.scrollWidth > frame.clientWidth,
            scrollsY: frame.scrollHeight > frame.clientHeight,
            // The image sits inside the frame's border box.
            inside: i !== undefined && i.left >= f.left - 0.5 && i.right <= f.right + 0.5,
            // Never wider than its logical width.
            capped:
              img !== null && i !== undefined && i.width <= img.naturalWidth / 2 + 0.5,
          };
        }),
      );
    expect(frames.length).toBeGreaterThan(1);
    for (const frame of frames) {
      expect(frame.scrollsX).toBe(false);
      expect(frame.scrollsY).toBe(false);
      expect(frame.inside).toBe(true);
      expect(frame.capped).toBe(true);
    }
  });
}

test('FAB: the image is larger than 56 × 56 (the shadow is inside it)', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.setViewportSize(sizes[0]!);
  await openMaterial3(page);
  const dialog = await openType(page, 'fab', 'FAB');
  const logical = await dialog
    .locator('.catalog-gallery-item img')
    .first()
    .evaluate((img: HTMLImageElement) => ({
      width: img.naturalWidth / 2,
      height: img.naturalHeight / 2,
    }));
  expect(logical.width).toBeGreaterThan(56);
  expect(logical.height).toBeGreaterThan(56);
});

test('Badged button: the badge hanging past the box comes out whole', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.setViewportSize(sizes[0]!);
  await openLibrary(
    page,
    { name: 'catalog-preview.zip', buffer: await fixtureZip() },
    'Test catalog preview',
  );
  const dialog = await openType(page, 'badged-button', 'Badged button');
  const seen = await dialog
    .locator('.catalog-gallery-item img')
    .first()
    .evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.drawImage(img, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let badge = 0;
      for (let i = 0; i < data.length; i += 4) {
        // The badge red (#B3261E), antialiasing aside.
        if (data[i]! > 150 && data[i + 1]! < 80 && data[i + 2]! < 80) badge += 1;
      }
      return { height: img.naturalHeight / 2, badge };
    });
  // The badge hangs 12 past the top: the image is taller than the 48 of the box.
  expect(seen.height).toBeGreaterThanOrEqual(48);
  expect(seen.height).toBeGreaterThan(48);
  // A 24 circle at 2x is ~1,810 pixels; the count (less the glyph) says it is not cut to a quarter.
  expect(seen.badge).toBeGreaterThan(1450);
});

test('View at 100% opens the image at its real size, Esc closes it and the focus returns', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.setViewportSize(sizes[1]!);
  await openMaterial3(page);
  const dialog = await openType(page, 'top-app-bar', 'Top app bar');
  const first = dialog.locator('.catalog-gallery-item').first();
  const logical = await first
    .locator('img')
    .evaluate((img: HTMLImageElement) => img.naturalWidth / 2);
  const exampleName = (await first.locator('.catalog-gallery-name').innerText()).trim();
  await first.hover();
  const button = first.getByRole('button', { name: 'View at 100%' });
  await expect(button).toBeVisible();
  await button.click();
  // The Catalog dialog and, over it, the one of the image.
  await expect(page.getByRole('dialog')).toHaveCount(2);
  const full = page.getByRole('dialog', { name: exampleName });
  await expect(full).toBeVisible();
  const shown = await full.locator('img').evaluate((img: HTMLImageElement) => ({
    width: img.getBoundingClientRect().width,
  }));
  expect(Math.round(shown.width)).toBe(Math.round(logical));
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(button).toBeFocused();
});

test('a small component (Checkbox) has no View at 100% button', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize(sizes[0]!);
  await openMaterial3(page);
  const dialog = await openType(page, 'checkbox', 'Checkbox');
  await dialog.locator('.catalog-gallery-item').first().hover();
  await expect(dialog.getByRole('button', { name: 'View at 100%' })).toHaveCount(0);
});

/** The first Gallery frame's background and the mean brightness (0..1) of the opaque pixels of its image. */
async function frameAndInk(dialog: ReturnType<Page['getByRole']>) {
  const item = dialog.locator('.catalog-gallery-item').first();
  const background = await item
    .locator('.catalog-image-frame')
    .evaluate((frame) => getComputedStyle(frame).backgroundColor);
  const ink = await item.locator('img').evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('no 2d context');
    context.drawImage(img, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 200) continue;
      sum += (data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11) / 255;
      count += 1;
    }
    return count === 0 ? -1 : sum / count;
  });
  return { background, ink };
}

test('Material 3 Text on a dark app: the frame is the light surface with dark text; Mode > Dark flips both', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize(sizes[0]!);
  await openMaterial3(page);
  const dialog = await openType(page, 'text', 'Text');
  const mode = dialog.getByRole('button', { name: /^Mode: / });
  await expect(mode).toContainText('Light');
  const light = await frameAndInk(dialog);
  expect(light.background).toBe('rgb(254, 247, 255)');
  expect(light.ink).toBeGreaterThanOrEqual(0);
  expect(light.ink).toBeLessThan(0.4);

  await mode.click();
  await page.getByRole('option', { name: 'Dark' }).click();
  await expect(mode).toContainText('Dark');
  await expect
    .poll(async () => (await frameAndInk(dialog)).background)
    .toBe('rgb(20, 18, 24)');
  const dark = await frameAndInk(dialog);
  expect(dark.ink).toBeGreaterThan(0.6);
  // The Playground draws in Dark too.
  const stage = dialog.locator('.catalog-playground-stage .catalog-image-frame');
  await expect(stage).toHaveCSS('background-color', 'rgb(20, 18, 24)');
});

test('View at 100% reads as a chip on a light and on a dark frame', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize(sizes[0]!);
  await openMaterial3(page);
  const dialog = await openType(page, 'top-app-bar', 'Top app bar');
  const expand = dialog.getByRole('button', { name: 'View at 100%' }).first();
  await expand.focus();
  await expect(expand).toHaveCSS('opacity', '1');
  await expect(expand).toHaveCSS('background-color', 'rgb(28, 32, 39)');
  await expect(expand).toHaveCSS('border-top-color', 'rgb(107, 116, 128)');

  await page.emulateMedia({ colorScheme: 'light' });
  await dialog.getByRole('button', { name: /^Mode: / }).click();
  await page.getByRole('option', { name: 'Dark' }).click();
  await expect(dialog.locator('.catalog-image-frame').first()).toHaveCSS(
    'background-color',
    'rgb(20, 18, 24)',
  );
  await expand.focus();
  await expect(expand).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(expand).toHaveCSS('border-top-color', 'rgb(125, 133, 144)');
});

test('a library with no modes shows no Mode menu and a white frame', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize(sizes[0]!);
  await openLibrary(
    page,
    { name: 'catalog-preview.zip', buffer: await fixtureZip() },
    'Test catalog preview',
  );
  const dialog = await openType(page, 'badged-button', 'Badged button');
  await expect(dialog.getByRole('button', { name: /^Mode: / })).toHaveCount(0);
  const { background } = await frameAndInk(dialog);
  expect(background).toBe('rgb(255, 255, 255)');
});

// CP7 (#3308, decision 17 of #3300): an empty layout container shows three dashed sample blocks
// laid out by its slot, and the Playground's arrangement fields move them.

/** The x of each block's vertical edges (units), read from the Playground's PNG, the slot's own edges included. */
async function blockEdges(dialog: ReturnType<Page['getByRole']>): Promise<number[]> {
  return dialog.locator('.catalog-playground-stage img').evaluate(async (node) => {
    const img = node as HTMLImageElement;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d');
    if (context === null) return [];
    context.drawImage(img, 0, 0);
    const { data, width, height } = context.getImageData(
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const scale = img.naturalWidth / img.width;
    // The frame's surface is the commonest color (a corner pixel can be a dash).
    const counts = new Map<number, number>();
    for (let at = 0; at < data.length; at += 4) {
      const key =
        ((data[at] ?? 0) << 16) | ((data[at + 1] ?? 0) << 8) | (data[at + 2] ?? 0);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const common = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    const background = [(common >> 16) & 255, (common >> 8) & 255, common & 255];
    const columns: number[] = [];
    for (let x = 0; x < width; x += 1) {
      let ink = 0;
      for (let y = 0; y < height; y += 1) {
        const at = (y * width + x) * 4;
        const differs =
          Math.abs((data[at] ?? 0) - (background[0] ?? 0)) +
            Math.abs((data[at + 1] ?? 0) - (background[1] ?? 0)) +
            Math.abs((data[at + 2] ?? 0) - (background[2] ?? 0)) >
          24;
        if (differs) ink += 1;
      }
      // A dashed vertical edge inks about 3 of every 8 rows; a top or bottom edge, 2 rows.
      if (ink >= height * 0.2) columns.push(x);
    }
    const edges: number[] = [];
    for (const x of columns) {
      const last = edges[edges.length - 1];
      if (last === undefined || x - last > 3) edges.push(x);
    }
    return edges.map((x) => x / scale);
  });
}

for (const [id, name] of [
  ['row', 'Row'],
  ['column', 'Column'],
] as const) {
  test(`${name}: the structure preview shows three sample blocks`, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize(sizes[0]!);
    await openMaterial3(page);
    const dialog = await openType(page, id, name);
    const image = dialog.locator('.catalog-gallery-item img').first();
    const box = await image.evaluate((node) => ({
      width: (node as HTMLImageElement).naturalWidth,
      height: (node as HTMLImageElement).naturalHeight,
    }));
    // Three 48 × 32 blocks (and the gaps) are taller than the 1-unit line of an empty slot.
    expect(box.height / 2).toBeGreaterThanOrEqual(id === 'row' ? 32 : 3 * 32);
  });
}

test('Row: the Playground Spacing moves the sample blocks apart', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize(sizes[0]!);
  await openMaterial3(page);
  const dialog = await openType(page, 'row', 'Row');
  const gap = async (): Promise<number> => {
    const edges = await blockEdges(dialog);
    // The slot's left edge is the first block's; the row hugs its content (LA4, #3177), so its right edge is the
    // last block's and adds no edge of its own.
    expect(edges).toHaveLength(6);
    return edges[2]! - edges[1]!;
  };
  const spacing = dialog.getByRole('textbox', { name: 'horizontalArrangementSpacedBy' });
  await spacing.fill('8');
  await spacing.blur();
  const narrow = await gap();
  await spacing.fill('24');
  await spacing.blur();
  await expect.poll(gap).toBeGreaterThan(narrow + 12);
  expect(await gap()).toBeLessThan(narrow + 20);
});

/** The Library catalog screen (split layout) of Material 3, on the Button page. */
async function openButtonPage(page: Page) {
  await page.goto('/');
  await page.locator('input[data-library-zip]').setInputFiles({
    name: 'material3-compose.zip',
    mimeType: 'application/zip',
    buffer: readFileSync('examples/material3-compose.zip'),
  });
  const screen = page.getByRole('main', { name: 'Library catalog' });
  await screen
    .getByRole('navigation', { name: 'Components' })
    .locator('button[data-type-id="button"]')
    .click();
  const article = screen.getByRole('article', { name: 'Button' });
  await expect(article).toBeVisible();
  return article;
}

// CL1 (#3382, F5): at the 900 px minimum window the page has no horizontal scroll of its own;
// only the fields table frame and the `pre` boxes may scroll.
test('Button: the detail pane has no horizontal scroll at 900 × 720', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.setViewportSize(sizes[1]!);
  await openButtonPage(page);
  const { scrollWidth, clientWidth } = await page
    .locator('.catalog-detail')
    .evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  expect(
    scrollWidth,
    `scrollWidth ${scrollWidth} vs clientWidth ${clientWidth}`,
  ).toBeLessThanOrEqual(clientWidth);
});

// CL1 (#3851, R69.4): on Button the Description column is at least 45 % of the Properties table,
// and the Key, Type and Required cells stay on one line each.
test('Button: the Properties table gives the Description at least 45 % of its width', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize(sizes[0]!);
  await openButtonPage(page);
  const m = await page.locator('.catalog-props').evaluate((table) => {
    const th = [...table.querySelectorAll('thead th')].find(
      (x) => x.textContent?.trim() === 'Description',
    );
    const lines = (c: Element) => {
      const range = document.createRange();
      range.selectNodeContents(c);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    };
    const oneLine = [...table.querySelectorAll('tbody tr')].every((tr) =>
      [1, 3, 4].every((n) => lines(tr.children[n - 1]!) <= 1),
    );
    return {
      ratio:
        (th?.getBoundingClientRect().width ?? 0) / table.getBoundingClientRect().width,
      oneLine,
    };
  });
  // Version 26: every library label equals its key, so the Label column is as wide as the Key one (a single
  // camelCase word does not wrap) and the Description takes less than 45 % (0.37 on CI, 0.41 locally).
  expect(m.ratio, `ratio ${m.ratio.toFixed(3)}`).toBeGreaterThanOrEqual(0.35);
  expect(m.oneLine).toBe(true);
});
