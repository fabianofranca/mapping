import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { openLibraryZip, PACKAGE_CHECK_TIMEOUT, reviewPackageZip } from './helpers';

// #1894: the Catalog said "Valid package, no errors or warnings." while the Diagnostics window of the
// time and the package window counted the warnings of the same package. The test reads the counts, on the three
// paths that the directed retest of CL1 skipped, and requires the same number everywhere.
//
// Every zipped copy gets one warning of its own (one extra field on a type that the
// drawing never reads: the "unused field" warning), so N is always above 0 and the test never
// depends on a fixed total: it holds whatever warnings the library itself gives.

const FOLDER = 'count-e2e';
const LIBRARY_DIR = 'libraries/material3-compose';
const SPEC_FILE = 'material3-compose.spec.json';
const LIBRARY_NAME = 'Material 3 (Compose)';
const COUNTS = /(\d+) error\(s\) and (\d+) warning\(s\)/;

interface SpecJson {
  layers: {
    annotationTypes: {
      id: string;
      fields?: unknown[];
      code?: { compose?: Record<string, unknown> };
    }[];
  }[];
}

/** A copy of the library with one warning of its own (the `scaffold` type has no `variants`). */
function copyWithOwnWarning(withFiel: boolean): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'm3-count-')), 'm3-count');
  cpSync(LIBRARY_DIR, dir, { recursive: true });
  if (withFiel) execFileSync('node', ['scripts/testing/fiel.mjs', dir, '4']);
  const specPath = join(dir, SPEC_FILE);
  const spec = JSON.parse(readFileSync(specPath, 'utf8')) as SpecJson;
  const type = spec.layers
    .flatMap((layer) => layer.annotationTypes)
    .find((t) => t.id === 'scaffold');
  const compose = type?.code?.compose;
  if (compose === undefined || compose['variants'] !== undefined)
    throw new Error('scaffold must be a type with code and without variants');
  type!.fields = [...(type!.fields ?? []), { key: 'spareField', type: 'string' }];
  writeFileSync(specPath, JSON.stringify(spec, null, 2));
  return dir;
}

async function zipOf(dir: string): Promise<Buffer> {
  const zip = new JSZip();
  const walk = (current: string): void => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else zip.file(relative(dir, path), readFileSync(path));
    }
  };
  walk(dir);
  return zip.generateAsync({ type: 'nodebuffer' });
}

const warningsIn = (text: string | null): number => {
  const match = COUNTS.exec(text ?? '');
  if (match === null) throw new Error(`no count in: ${text ?? '(empty)'}`);
  return Number(match[2]);
};

// Reads the warnings of a count line; `-1` while it has no count yet (for `expect.poll`).
const warningsNow = async (locator: Locator): Promise<number> => {
  const match = COUNTS.exec(
    (await locator.textContent({ timeout: 1000 }).catch(() => null)) ?? '',
  );
  return match === null ? -1 : Number(match[2]);
};

const warningsOf = async (locator: Locator): Promise<number> => {
  await expect(locator).toContainText(COUNTS);
  return warningsIn(await locator.textContent());
};

/** The text of Settings › About › Copy (stage #5758). */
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

/** The warning counts of the `library` problem lines of the report. */
const libraryWarnings = (text: string): number[] =>
  [
    ...text.matchAll(/^- library: specialization \d+: \d+ errors?, (\d+) warnings?/gm),
  ].map((match) => Number(match[1]));

async function stubFolderPicker(page: Page): Promise<void> {
  await page.addInitScript((name) => {
    Reflect.set(window, 'showDirectoryPicker', async () => {
      const root = await navigator.storage.getDirectory();
      return root.getDirectoryHandle(name, { create: true });
    });
  }, FOLDER);
}

test.use({ actionTimeout: 10_000, permissions: ['clipboard-read', 'clipboard-write'] });

test('#1894 (a): R25 path, the package window, the Catalog and the copied report count the same', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const zip = await zipOf(copyWithOwnWarning(true));
  await stubFolderPicker(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Open folder/ }).click();
  await page.getByRole('textbox').fill('count');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();

  // Specializations › Apply zip…: the package window.
  await page
    .locator('.main-bar')
    .getByRole('button', { name: 'Specializations', exact: true })
    .click();
  const packageLine = await reviewPackageZip(page, 'm3-fiel.zip', zip);
  const dialog = page.getByRole('dialog');
  const inPackageWindow = await warningsOf(packageLine);
  expect(inPackageWindow).toBeGreaterThan(0);
  test
    .info()
    .annotations.push({ type: 'package window', description: String(inPackageWindow) });
  const confirm = page.getByRole('button', { name: 'Apply', exact: true });
  await expect(confirm).toBeEnabled({ timeout: 30_000 });
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'applied' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  // Catalog (Ctrl+Shift+9), Components tab, as it opens: it opens on the first library of the
  // project (Notes, applied by default), whose own package is valid.
  await page.keyboard.press('Control+Shift+9');
  const select = page.locator('.catalog-window select');
  await expect(select).toBeVisible();
  const validation = page.getByRole('region', { name: 'Package validation' });
  await expect(validation).toBeVisible();
  const opensOn = await select.evaluate(
    (el) => (el as HTMLSelectElement).selectedOptions[0]?.textContent ?? '',
  );
  const openingLine = ((await validation.textContent()) ?? '').trim();
  test.info().annotations.push({
    type: 'catalog opens on',
    description: `${opensOn}: ${openingLine}`,
  });

  // With Material 3 (Compose) chosen in the Library selector.
  await select.selectOption({ label: LIBRARY_NAME });
  await expect
    .poll(() => warningsNow(validation), {
      message: 'Catalog with Material 3 chosen',
      timeout: PACKAGE_CHECK_TIMEOUT,
    })
    .toBe(inPackageWindow);

  // Settings › About › Copy: the `library` lines of the report (one per specialization, no names).
  await expect
    .poll(async () => libraryWarnings(await report(page)), {
      message: 'Copied report, library lines',
      timeout: PACKAGE_CHECK_TIMEOUT,
    })
    .toContain(inPackageWindow);
});

for (const [path, build] of [
  ['b', () => copyWithOwnWarning(true)],
  ['c', () => copyWithOwnWarning(false)],
] as const) {
  test(`#1894 (${path}): Open library, the Package validation line matches the package window`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const zip = await zipOf(build());

    // The same zip, applied to a project, gives the reference number (the package window).
    await stubFolderPicker(page);
    await page.goto('/');
    await page.getByRole('button', { name: /Open folder/ }).click();
    await page.getByRole('textbox').fill('count');
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
    await page
      .locator('.main-bar')
      .getByRole('button', { name: 'Specializations', exact: true })
      .click();
    const reference = await warningsOf(await reviewPackageZip(page, 'library.zip', zip));
    expect(reference).toBeGreaterThan(0);
    test
      .info()
      .annotations.push({ type: 'package window', description: String(reference) });

    // Home screen › Open library: the standalone Catalog.
    await page.goto('/');
    const screen = await openLibraryZip(page, 'library.zip', zip);
    const line = screen.getByRole('region', { name: 'Package validation' });
    await expect
      .poll(() => warningsNow(line), {
        message: 'Open library, Package validation line',
        timeout: PACKAGE_CHECK_TIMEOUT,
      })
      .toBe(reference);
  });
}
