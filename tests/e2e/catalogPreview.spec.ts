import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { createProject, projectAction } from './helpers';

// CP6 (#3307, decision 16 of #3300): the preview draws in a mode of the library on that mode's
// surface, whatever the app theme; the Mode selector switches it.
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
  await expect(confirm).toBeEnabled();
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
  const mode = dialog.getByRole('group', { name: 'Mode' });
  await expect(mode.getByRole('button', { name: 'Light' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const light = await frameAndInk(dialog);
  expect(light.background).toBe('rgb(254, 247, 255)');
  expect(light.ink).toBeGreaterThanOrEqual(0);
  expect(light.ink).toBeLessThan(0.4);

  await mode.getByRole('button', { name: 'Dark' }).click();
  await expect
    .poll(async () => (await frameAndInk(dialog)).background)
    .toBe('rgb(20, 18, 24)');
  const dark = await frameAndInk(dialog);
  expect(dark.ink).toBeGreaterThan(0.6);
  // The Playground draws in Dark too.
  const stage = dialog.locator('.catalog-playground-stage .catalog-image-frame');
  await expect(stage).toHaveCSS('background-color', 'rgb(20, 18, 24)');
});

test('a library with no modes shows no Mode selector and a white frame', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize(sizes[0]!);
  await openLibrary(
    page,
    { name: 'catalog-preview.zip', buffer: await fixtureZip() },
    'Test catalog preview',
  );
  const dialog = await openType(page, 'badged-button', 'Badged button');
  await expect(dialog.getByRole('group', { name: 'Mode' })).toHaveCount(0);
  const { background } = await frameAndInk(dialog);
  expect(background).toBe('rgb(255, 255, 255)');
});
