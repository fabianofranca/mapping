import { createPerson, personFilePath, serializePerson } from '../../src/model';
import { expect, test, type Page } from '@playwright/test';
import { fixtureFiles } from './proposalFixture';

// Stage #4378, phase SF5: the shared folder from Settings, the invite in a second project and the
// not-connected notice after this computer forgets the folder. FOLDER projects (OPFS folders play
// the chosen ones; `window.__next` names the one the next picker returns).

test.use({ viewport: { width: 1280, height: 860 } });

const ANA = createPerson({
  id: 'ana',
  name: 'Ana Souza',
  email: 'ana@example.com',
  role: 'Designer',
  at: '2026-12-01T10:00:00.000Z',
});

interface Seed {
  readonly path: string;
  readonly data: number[];
}

function projectSeed(withAna: boolean): Seed[] {
  const files = [...fixtureFiles()].map(([path, data]) => ({
    path,
    data: [...(typeof data === 'string' ? Buffer.from(data) : data)],
  }));
  if (withAna)
    files.push({
      path: personFilePath(ANA.id),
      data: [...Buffer.from(serializePerson(ANA))],
    });
  return files;
}

/** Installs the OPFS picker; `seeds` fills a folder the first time it is created. */
async function installPicker(page: Page, seeds: Record<string, Seed[]>): Promise<void> {
  await page.addInitScript((all) => {
    Reflect.set(window, 'showDirectoryPicker', async () => {
      const name = String(Reflect.get(window, '__next'));
      const root = await navigator.storage.getDirectory();
      let fresh = false;
      try {
        await root.getDirectoryHandle(name);
      } catch {
        fresh = true;
      }
      const dir = await root.getDirectoryHandle(name, { create: true });
      if (!fresh) return dir;
      for (const f of all[name] ?? []) {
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
  }, seeds);
}

const pick = (page: Page, name: string) =>
  page.evaluate((n) => Reflect.set(window, '__next', n), name);

async function openProject(page: Page, name: string): Promise<void> {
  await pick(page, name);
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
}

/** "Who are you?" opens by itself once the project has people: read without signing. */
async function justRead(page: Page): Promise<void> {
  const who = page.getByRole('dialog', { name: 'Who are you?' });
  await who.waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  if (await who.isVisible()) await page.keyboard.press('Escape');
  await expect(who).toHaveCount(0);
}

/** Whether `people/ana.json` exists in the OPFS folder `name` (or its `people/` subfolder). */
function hasAna(page: Page, name: string): Promise<boolean> {
  return page.evaluate(async (n) => {
    try {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(n);
      const people = await dir.getDirectoryHandle('people');
      await people.getFileHandle('ana.json');
      return true;
    } catch {
      return false;
    }
  }, name);
}

const settings = (page: Page) => page.getByRole('dialog', { name: 'Settings' });

test('a project sets up the shared folder, another accepts the invite, and the notice reconnects', async ({
  page,
}) => {
  await installPicker(page, {
    'sf-a': projectSeed(true),
    'sf-b': projectSeed(false),
    'sf-shared': [],
  });
  await page.goto('/');
  await openProject(page, 'sf-a');
  await justRead(page);

  // Project A: no known folder on this computer yet, so no invite; Settings sets it up.
  await expect(page.getByRole('button', { name: 'Use the shared folder' })).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await pick(page, 'sf-shared');
  await settings(page).getByRole('button', { name: 'Choose shared folder…' }).click();
  await settings(page).getByRole('button', { name: 'Use this folder' }).click();
  await expect(settings(page).getByText(/Connected: sf-shared/)).toBeVisible();
  await settings(page).getByRole('button', { name: 'Close' }).first().click();
  // The people moved into the shared folder and left the project.
  expect(await hasAna(page, 'sf-shared')).toBe(true);
  expect(await hasAna(page, 'sf-a')).toBe(false);

  // Project B, in a new visit: the invite names the folder; one click uses it.
  await page.goto('/');
  await openProject(page, 'sf-b');
  await expect(
    page.getByText("Use the team's shared folder “sf-shared” for this project's people?"),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Use the shared folder' }).click();
  await expect(page.getByRole('button', { name: 'Use the shared folder' })).toHaveCount(
    0,
  );
  await justRead(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(
    settings(page).getByText(/Connected: sf-shared \(1 profile\(s\)\)/),
  ).toBeVisible();
  await settings(page).getByRole('button', { name: 'Close' }).first().click();

  // This computer forgets its folders: project A says so and connects from the notice.
  await page.goto('/');
  await page.evaluate(async () => {
    const dbs = (await indexedDB.databases()).filter((d) =>
      (d.name ?? '').includes('shared-folders'),
    );
    await Promise.all(
      dbs.map(
        (d) =>
          new Promise<void>((resolve) => {
            const req = indexedDB.deleteDatabase(d.name!);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
          }),
      ),
    );
  });
  await openProject(page, 'sf-a');
  await expect(
    page.getByText(/This project uses the team's shared folder/),
  ).toBeVisible();
  await pick(page, 'sf-shared');
  await page.getByRole('button', { name: 'Connect…' }).click();
  await expect(page.getByText(/This project uses the team's shared folder/)).toHaveCount(
    0,
  );
});
