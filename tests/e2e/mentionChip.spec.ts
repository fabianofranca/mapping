import { expect, test, type Locator, type Page } from '@playwright/test';
import { chipFiles } from './mentionChipFixture';

// Stage #4537, phase C3: a note whose text mentions Ana (with a photo) and Bruno (without one) draws two chips on the
// canvas, one with the photo; renaming Bruno redraws his chip with the new name and `mapping.json` stays as it was.

test.use({ viewport: { width: 1280, height: 860 } });

const FOLDER = 'mention-chip-e2e';

async function openFolder(page: Page): Promise<void> {
  await page.addInitScript(
    ([name, list]) => {
      if (localStorage.getItem('seeded')) return;
      localStorage.setItem('seeded', '1');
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
    [FOLDER, chipFiles()] as const,
  );
  await page.goto('/');
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page
    .getByRole('dialog', { name: 'Who are you?' })
    .getByRole('button', { name: /Ana Souza/ })
    .click();
}

const savedProject = (page: Page): Promise<string> =>
  page.evaluate(async (folder) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(folder);
    return (await (await dir.getFileHandle('mapping.json')).getFile()).text();
  }, FOLDER);

async function settled(canvas: Locator): Promise<Buffer> {
  let last = await canvas.screenshot();
  for (let i = 0; i < 30; i++) {
    const next = await canvas.screenshot();
    if (next.equals(last)) return next;
    last = next;
  }
  return last;
}

test('the note draws a chip per mention, Ana with her photo and Bruno with his initials, and a rename follows', async ({
  page,
}) => {
  await openFolder(page);
  const host = page.locator('.canvas-host');
  await expect(host).toHaveAttribute('data-mention-chips', '2');
  await expect(host).toHaveAttribute('data-mention-photos', '1');
  const before = await savedProject(page);
  const canvas = page.locator('.canvas-area canvas').first();
  const drawn = await settled(canvas);

  // Ana is mentioned: "Mentions to you" opens on load.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Signing as Ana Souza' }).click();
  await page.getByRole('menuitem', { name: 'People of the project…' }).click();
  const people = page.getByRole('dialog', { name: 'People of the project' });
  await people.getByRole('button', { name: 'Actions for Bruno Lima' }).click();
  await page.getByRole('menuitem', { name: 'Edit…' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Bruno Costa');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(
    people.locator('.people-row-name', { hasText: 'Bruno Costa' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  await expect
    .poll(async () => (await settled(canvas)).equals(drawn), { timeout: 5000 })
    .toBe(false);
  await expect(host).toHaveAttribute('data-mention-chips', '2');
  await expect(host).toHaveAttribute('data-mention-photos', '1');
  expect(await savedProject(page)).toBe(before);
});
