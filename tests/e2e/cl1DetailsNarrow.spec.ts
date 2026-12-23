import { expect, test, type Page } from '@playwright/test';
import { createProject, enterEdit } from './helpers';
import { mentionsFiles } from './mentionsFixture';

// Stage #4149, fix phase CL1 (findings 1.12 and 1.13): Details at 900 x 720. The person chips read whole
// names, and the Details of a canvas note does not scroll sideways.

test.use({ viewport: { width: 900, height: 720 } });

async function openFolder(page: Page): Promise<void> {
  const files = [...mentionsFiles()].map(([path, data]) => ({
    path,
    data: [...Buffer.from(data)],
  }));
  await page.addInitScript((list) => {
    if (localStorage.getItem('seeded')) return;
    localStorage.setItem('seeded', '1');
    localStorage.setItem(
      'mapping.toolWindows',
      JSON.stringify({ open: ['tree', 'details'] }),
    );
    Reflect.set(window, 'showDirectoryPicker', async () => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('cl1-narrow', { create: true });
      for (const f of list) {
        const parts = f.path.split('/');
        let d = dir;
        for (const part of parts.slice(0, -1))
          d = await d.getDirectoryHandle(part, { create: true });
        const h = await d.getFileHandle(parts[parts.length - 1]!, { create: true });
        const w = await h.createWritable();
        await w.write(new Uint8Array(f.data));
        await w.close();
      }
      return dir;
    });
  }, files);
  await page.goto('/');
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page
    .getByRole('dialog', { name: 'Who are you?' })
    .getByRole('button', { name: /Ana Souza/ })
    .click();
}

const details = (page: Page) => page.getByRole('region', { name: 'Details' });

/** `[clientWidth, scrollWidth]` of the chip names that are cut. */
const cutNames = (page: Page) =>
  details(page)
    .locator('.person-field .mention-chip-name')
    .evaluateAll((names) =>
      names
        .filter((n) => n.scrollWidth > n.clientWidth)
        .map((n) => [n.textContent, n.clientWidth, n.scrollWidth]),
    );

const overflow = (page: Page) =>
  details(page)
    .locator('.tool-window-body')
    .evaluate((body) => body.scrollWidth - body.clientWidth);

test('the person chips of Details keep whole names (CL1.12)', async ({ page }) => {
  await openFolder(page);
  await page
    .locator('.tree-label', { hasText: /Review card/ })
    .first()
    .click();
  const add = async (field: string, pick: string) => {
    await details(page)
      .getByRole('group', { name: field })
      .getByRole('button', { name: 'Add person' })
      .click();
    if (pick.includes('@')) {
      await page.getByRole('textbox', { name: 'Filter people' }).fill(pick);
      await page.getByRole('option', { name: `Use ${pick}` }).click();
    } else await page.getByRole('option', { name: new RegExp(pick) }).click();
  };
  await add('Owner', 'Ana Souza');
  await add('Watchers', 'Ana Souza');
  await add('Watchers', 'Bruno Lima');
  await add('Watchers', 'carla.fernandes@example.com');
  await expect(details(page).locator('.person-field .mention-chip')).toHaveCount(4);
  await page.screenshot({ path: test.info().outputPath('chips.png') });
  expect(await cutNames(page)).toEqual([]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test('the Details of a canvas note does not scroll sideways (CL1.13)', async ({
  page,
}) => {
  await createProject(page, 'Narrow note');
  await enterEdit(page);
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page.getByRole('button', { name: 'Add to canvas: Note', exact: true }).click();
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(details(page).getByRole('region', { name: 'Annotations' })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('note.png') });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
