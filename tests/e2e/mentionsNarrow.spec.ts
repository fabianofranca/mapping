import { expect, test, type Locator, type Page } from '@playwright/test';
import { ANA_EMAIL, mentionsFiles } from './mentionsFixture';

// Stage #4149, fix phase CL1 (finding 2 of the tester round): the chips of Details at
// 900 x 720, with the same FOLDER project of `mentions.spec.ts` (two people, a `review-card` marking).

test.use({ viewport: { width: 900, height: 720 } });

const FOLDER = 'mentions-e2e';

async function openFolder(page: Page): Promise<void> {
  const files = [...mentionsFiles()].map(([path, data]) => ({
    path,
    data: [...Buffer.from(data)],
  }));
  await page.addInitScript(
    ([name, list]) => {
      if (localStorage.getItem('seeded')) return;
      localStorage.setItem('seeded', '1');
      localStorage.setItem(
        'mapping.toolWindows',
        JSON.stringify({ open: ['tree', 'details'] }),
      );
      Reflect.set(window, 'showDirectoryPicker', async () => {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(name, { create: true });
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
    },
    [FOLDER, files] as const,
  );
  await page.goto('/');
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  // "Who are you?": sign as Ana.
  await page
    .getByRole('dialog', { name: 'Who are you?' })
    .getByRole('button', { name: /Ana Souza/ })
    .click();
  await page
    .locator('.tree-label', { hasText: /Review card/ })
    .first()
    .click();
}

test('At 900 x 720 the person and mention chips of Details keep their names', async ({
  page,
}) => {
  await openFolder(page);
  const details = page.getByRole('region', { name: 'Details' });
  await details
    .getByRole('group', { name: 'Owner' })
    .getByRole('button', { name: 'Add person' })
    .click();
  await page.getByRole('option', { name: /Bruno Lima/ }).click();
  const summary = details.getByRole('combobox', { name: 'Summary' });
  await summary.fill(`Ping @[${ANA_EMAIL}] ok`);
  await summary.press('Enter');
  await page.locator('main[data-canvas-area]').focus();
  // Finding 2: the chip's name was cut to nothing (Summary) or to "Bru…" (Owner).
  const summaryName = details.locator('.mention-box-view .mention-chip-name');
  const ownerName = details.locator('.person-field .mention-chip-name');
  await expect(summaryName).toBeVisible();
  const widths = async (l: Locator) => (await l.boundingBox())?.width ?? 0;
  expect(await widths(summaryName)).toBeGreaterThan(10);
  expect(await widths(ownerName)).toBeGreaterThan(55);
});
