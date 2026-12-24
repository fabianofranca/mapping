import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createProject, projectAction, enterEdit } from './helpers';

// The list's component buttons: the "Design rules" entry (`design:`) is not a component.
const COMPONENT_BUTTONS = 'button[data-type-id]:not([data-type-id="design:"])';

// Library stage, B5: Catalog opened from the home screen (no project) and from inside the project.

const PACKAGE_DIR = 'tests/fixtures/material3';

/** Zip of the Material 3 package, generated on the fly from the repository folder. */
async function packageZip(extraDoc?: {
  readonly path: string;
  readonly append: string;
}): Promise<Buffer> {
  const zip = new JSZip();
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else {
        const rel = relative(PACKAGE_DIR, path);
        const bytes = readFileSync(path);
        zip.file(
          rel,
          extraDoc?.path === rel ? `${bytes.toString('utf8')}${extraDoc.append}` : bytes,
        );
      }
    }
  };
  walk(PACKAGE_DIR);
  return zip.generateAsync({ type: 'nodebuffer' });
}

test('Open library: list, Button page and playground that redraws', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[data-library-zip]').setInputFiles({
    name: 'material3.zip',
    mimeType: 'application/zip',
    buffer: await packageZip(),
  });

  const screen = page.getByRole('main', { name: 'Library catalog' });
  await expect(screen).toBeVisible();
  await expect(screen.locator('.catalog-screen-title')).toHaveText(
    'Material Design 3 (baseline)',
  );

  // Validation at the top and the 17 components in the list, by layer.
  const validation = screen.getByRole('region', { name: 'Package validation' });
  await expect(validation).toContainText('0 error(s) and 2 warning(s)');
  const list = screen.getByRole('navigation', { name: 'Components' });
  await expect(list.locator(COMPONENT_BUTTONS)).toHaveCount(17);

  // Search filters the list.
  await screen.getByRole('searchbox', { name: 'Search components' }).fill('chip');
  // The search ranks by purpose (B2): one "Results" section, Chip first with the reason it matched.
  const results = list.getByRole('region', { name: 'Results' });
  await expect(results).toBeVisible();
  await expect(results.locator('button[data-type-id]').first()).toHaveAttribute(
    'data-type-id',
    'm3-chip',
  );
  await expect(results.locator('.catalog-entry-why').first()).toHaveText('Name: chip');
  await screen.getByRole('searchbox', { name: 'Search components' }).fill('');
  await expect(list.locator(COMPONENT_BUTTONS)).toHaveCount(17);

  // Button page.
  await list.locator('button[data-type-id="m3-button"]').click();
  const article = screen.getByRole('article', { name: 'Button' });
  await expect(article).toBeVisible();
  for (const heading of ['Document', 'Properties', 'Sources', 'Gallery', 'Playground']) {
    await expect(article.getByRole('region', { name: heading })).toBeVisible();
  }
  // The fixture's Button declares no `code`: that section is not shown.
  for (const heading of ['Code']) {
    await expect(article.getByRole('region', { name: heading })).toHaveCount(0);
  }

  // Playground: changing the Label changes the drawn image.
  const drawing = article.getByRole('img', { name: /Drawing of Button/ });
  await expect(drawing).toBeVisible();
  const before = await drawing.getAttribute('src');
  expect(before).toBeTruthy();
  const label = article.getByLabel('Label', { exact: true });
  await label.fill('Confirm purchase');
  await label.press('Enter');
  await expect
    .poll(() =>
      article.getByRole('img', { name: /Drawing of Button/ }).getAttribute('src'),
    )
    .not.toBe(before);

  // Restore values returns to the initial drawing.
  await article.getByRole('button', { name: 'Restore values' }).click();
  await expect
    .poll(() =>
      article.getByRole('img', { name: /Drawing of Button/ }).getAttribute('src'),
    )
    .toBe(before);

  // Back to the home screen.
  await screen.getByRole('button', { name: 'Back to the home screen' }).click();
  await expect(screen).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open library' })).toBeVisible();
});

test('Open library: only the list and the page scroll; link goes back to the top and the notice stays in view', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('input[data-library-zip]').setInputFiles({
    name: 'material3.zip',
    mimeType: 'application/zip',
    buffer: await packageZip({
      path: 'docs/m3-button.md',
      append:
        '\n\n[See the Chip](mapping://material3/m3-chip)\n\n[Missing target](mapping://material3/does-not-exist)\n',
    }),
  });
  const screen = page.getByRole('main', { name: 'Library catalog' });
  await screen
    .getByRole('navigation', { name: 'Components' })
    .locator('button[data-type-id="m3-button"]')
    .click();
  const article = screen.getByRole('article', { name: 'Button' });
  await expect(article).toBeVisible();

  const detail = page.locator('.catalog-detail');
  const scrollDetail = () =>
    detail.evaluate((el) => {
      el.scrollTop = 400;
      return el.scrollTop;
    });
  expect(await scrollDetail()).toBeGreaterThan(0);
  // The window does not scroll: the component page does.
  expect(
    await page.evaluate(
      () => (document.scrollingElement?.scrollHeight ?? 0) <= window.innerHeight,
    ),
  ).toBe(true);

  await article.getByRole('link', { name: 'See the Chip' }).click();
  await expect(screen.getByRole('article', { name: 'Chip' })).toBeVisible();
  await expect.poll(() => detail.evaluate((el) => el.scrollTop)).toBe(0);

  // Link to a missing target: the notice stays inside the visible area.
  await screen
    .getByRole('navigation', { name: 'Components' })
    .locator('button[data-type-id="m3-button"]')
    .click();
  await expect(article).toBeVisible();
  expect(await scrollDetail()).toBeGreaterThan(0);
  await article.getByRole('link', { name: 'Missing target' }).click();
  await expect(page.locator('.catalog-notice')).toBeInViewport();
});

test('inside a project: apply the package, open the Catalog and add a component', async ({
  page,
}) => {
  await createProject(page, 'Screens');
  await enterEdit(page);
  const host = page.locator('.canvas-host');

  await page.getByRole('button', { name: 'New container' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Settings');
  await dialog.getByRole('button', { name: 'Create container' }).click();
  await expect(dialog).toBeHidden();

  // Only the notes library, applied by default: the Catalog lists the Note and there is no
  // screen component yet. In the Palette, the Note (floating) is added on the canvas.
  await page.keyboard.press('Control+Shift+9');
  await expect(page.locator('button[data-type-id="note"]')).toBeVisible();
  await expect(page.locator('button[data-type-id="m3-button"]')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Palette' }).click();
  await expect(page.getByRole('button', { name: 'Add to canvas: Note' })).toHaveText(
    'Add to canvas',
  );
  await page.getByRole('tab', { name: 'Components' }).click();

  await projectAction(page, 'Specializations');
  await page.locator('input[type=file][accept=".zip,application/zip"]').setInputFiles({
    name: 'material3.zip',
    mimeType: 'application/zip',
    buffer: await packageZip(),
  });
  const confirm = page.getByRole('button', { name: 'Apply', exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'applied' })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();

  // Components tab, now with two libraries: pick Material 3, and the Button opens the
  // page in a dialog with Add to container.
  await page
    .locator('.catalog-window select')
    .selectOption({ label: 'Material Design 3 (baseline)' });
  const entry = page.locator('button[data-type-id="m3-button"]');
  await expect(entry).toBeVisible();
  await entry.click();
  const pageDialog = page.getByRole('dialog', { name: 'Button' });
  await expect(pageDialog).toBeVisible();
  await pageDialog.getByRole('button', { name: 'Add to container' }).click();
  await expect(host).toHaveAttribute('data-components', /^[1-9]/);
});

test('Open library: the window never scrolls, even at the end of the list and the page', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('input[data-library-zip]').setInputFiles({
    name: 'material3.zip',
    mimeType: 'application/zip',
    buffer: readFileSync('examples/material3-compose.zip'),
  });
  const screen = page.getByRole('main', { name: 'Library catalog' });
  await screen
    .getByRole('navigation', { name: 'Components' })
    .locator('button[data-type-id="button"]')
    .click();
  await expect(screen.getByRole('article', { name: 'Button' })).toBeVisible();

  for (const selector of ['.catalog-list-scroll', '.catalog-detail']) {
    const area = page.locator(selector);
    await area.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const box = await area.boundingBox();
    if (!box) throw new Error(`${selector} has no box`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 10; i += 1) await page.mouse.wheel(0, 300);
    expect(
      await page.evaluate(
        () => (document.scrollingElement?.scrollHeight ?? 0) <= window.innerHeight,
      ),
      selector,
    ).toBe(true);
    await expect(
      screen.getByRole('button', { name: 'Back to the home screen' }),
    ).toBeInViewport();
  }
});

const FOLDER = 'playground-folder';

/** `mapping.json` of the folder, as it is on disk. */
const mappingText = (page: Page): Promise<string> =>
  page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(name);
    return (await (await dir.getFileHandle('mapping.json')).getFile()).text();
  }, FOLDER);

// Decision 17 of #5789: what is tried in the Playground never reaches the project.
test('a folder project: a style, a tag and a column tried leave mapping.json alone', async ({
  page,
}) => {
  // The folder picker is swapped for an OPFS folder: the file API is the same.
  await page.addInitScript((name) => {
    Reflect.set(window, 'showDirectoryPicker', async () => {
      const root = await navigator.storage.getDirectory();
      return root.getDirectoryHandle(name, { create: true });
    });
  }, FOLDER);
  await page.goto('/');
  await page.getByRole('button', { name: /Open folder/ }).click();
  await page.getByRole('textbox').fill('Playground');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);
  await page.keyboard.press('Control+Shift+9');
  await page.locator('button[data-type-id="note"]').click();
  const form = page.getByRole('dialog').locator('.catalog-playground-form');
  const drawing = page.getByRole('dialog').getByRole('img', { name: /Drawing of Note/ });
  await expect(drawing).toBeVisible();
  await expect.poll(() => mappingText(page)).toContain('"Playground"');
  const before = await mappingText(page);

  await form
    .locator('.props-value[data-field="$style"] select')
    .selectOption({ label: 'Example' });
  await expect(form.getByRole('button', { name: 'Detach' })).toBeVisible();
  const tags = form.locator('.props-value[data-field="tags"]');
  await tags.getByRole('combobox').fill('Tried');
  await tags.getByRole('combobox').press('Enter');
  await expect(tags.locator('.tag-chip')).toContainText(['Tried']);
  const rows = form.locator('[data-playground-table="rows"]');
  await rows.getByRole('button', { name: '+ Row' }).click();
  await rows.getByRole('button', { name: '+ Column' }).click();
  await expect(rows.getByRole('columnheader', { name: 'Column 3' })).toBeVisible();

  // Longer than the autosave delay.
  await page.waitForTimeout(2000);
  expect(await mappingText(page)).toBe(before);
});
