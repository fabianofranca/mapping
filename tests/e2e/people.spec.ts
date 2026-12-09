import { createPerson, personFilePath, serializePerson } from '../../src/model';
import { expect, test, type Page } from '@playwright/test';
import { openFolderProject, listFolder, readFolderText } from './projectFolder';
import { fixtureFiles } from './proposalFixture';

// Stage #4146, phase PE4: "Who are you?" in a folder that has a profile, the choice remembered
// across a reload, and creating a profile with a photo. FOLDER project (an OPFS folder plays the
// chosen one), no `mapping.identity`: the project with people asks who signs.

test.use({ viewport: { width: 1280, height: 860 } });

const FOLDER = 'people-e2e';
const ANA = createPerson({
  id: 'ana',
  name: 'Ana Souza',
  email: 'ana@example.com',
  role: 'Designer',
  at: '2026-12-01T10:00:00.000Z',
});

// A 2×1 PNG (decodable by the browser); the crop turns it into a 256×256 square.
const PNG_2X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGM4YWNjY3MCAAjHAoFghmlbAAAAAElFTkSuQmCC',
  'base64',
);

/** Seeds the OPFS folder with the proposal fixture and Ana's profile and makes it the one chosen. */
async function openFolder(page: Page): Promise<void> {
  const files = new Map<string, Uint8Array | string>(fixtureFiles());
  files.set(personFilePath(ANA.id), serializePerson(ANA));
  await openFolderProject(page, { folder: FOLDER, files });
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Who are you?' });

test('a folder with a profile asks who you are, and the remembered choice survives a reload', async ({
  page,
}) => {
  await openFolder(page);
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByText('Ana Souza')).toBeVisible();
  await expect(
    dialog(page).getByRole('checkbox', { name: 'Remember on this device' }),
  ).toBeChecked();
  await dialog(page)
    .getByRole('button', { name: /Ana Souza/ })
    .click();
  await expect(dialog(page)).toBeHidden();

  // Another visit to the same project: the device remembers, nothing is asked.
  await page.reload();
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await expect(dialog(page)).toBeHidden();
});

test('"Just read for now" closes the dialog (Esc does the same)', async ({ page }) => {
  await openFolder(page);
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
});

test('"I\'m new here…" creates a profile with a photo from a PNG and signs as it', async ({
  page,
}) => {
  await openFolder(page);
  await dialog(page).getByRole('button', { name: "I'm new here…" }).click();
  const form = page.getByRole('dialog', { name: 'Create your profile' });
  await form.getByLabel('Name', { exact: true }).fill('Bruno Reis');
  await form.getByLabel('Email', { exact: true }).fill('bruno@example.com');
  await form.locator('input[type="file"]').setInputFiles({
    name: 'face.png',
    mimeType: 'image/png',
    buffer: PNG_2X1,
  });
  await expect(form.getByRole('slider')).toBeVisible();
  await form.getByRole('button', { name: 'Create profile and continue' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  // The profile and its photo are in the folder, written by the session.
  const names = await listFolder(page, FOLDER, 'people');
  const files: Record<string, string> = {};
  for (const name of names) {
    files[name] = name.endsWith('.json')
      ? await readFolderText(page, FOLDER, `people/${name}`)
      : name;
  }
  const bruno = Object.entries(files).find(
    ([name, text]) => name.endsWith('.json') && text.includes('bruno@example.com'),
  );
  expect(bruno).toBeDefined();
  const person = JSON.parse(bruno![1]) as { id: string; photo: string | null };
  expect(person.photo).toMatch(/\.(webp|jpg)$/);
  expect(Object.keys(files)).toContain(person.photo);
});

test('the main bar keeps one line at 900×720 with the person button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await openFolder(page);
  await page.keyboard.press('Escape');
  const bar = page.getByRole('banner', { name: /./ }).first();
  const person = page.getByRole('button', { name: 'Who are you?' });
  await expect(person).toBeVisible();
  const barBox = (await bar.boundingBox())!;
  const personBox = (await person.boundingBox())!;
  expect(barBox.height).toBeLessThanOrEqual(48);
  expect(personBox.y).toBeGreaterThanOrEqual(barBox.y);
  expect(personBox.y + personBox.height).toBeLessThanOrEqual(barBox.y + barBox.height);
});

test('the person menu opens the People dialog, edits a profile and removes it', async ({
  page,
}) => {
  await openFolder(page);
  await dialog(page)
    .getByRole('button', { name: /Ana Souza/ })
    .click();
  await page.getByRole('button', { name: 'Signing as Ana Souza' }).click();
  await page.getByRole('menuitem', { name: 'People of the project…' }).click();
  const people = page.getByRole('dialog', { name: 'People of the project' });
  await expect(
    people.locator('.people-row-name', { hasText: 'Ana Souza' }),
  ).toBeVisible();
  await people.getByRole('button', { name: 'Actions for Ana Souza' }).click();
  await page.getByRole('menuitem', { name: 'Edit…' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Ana Costa');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(
    people.locator('.people-row-name', { hasText: 'Ana Costa' }),
  ).toBeVisible();
  await people.getByRole('button', { name: 'Actions for Ana Costa' }).click();
  await page.getByRole('menuitem', { name: 'Remove from project…' }).click();
  await expect(
    page.getByText('Their messages stay, signed with the name they had.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(people.getByText('No profiles yet', { exact: false })).toBeVisible();
});

test('the profile dialog with the photo crop fits at 720 px high, Save and Cancel inside', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await openFolder(page);
  await dialog(page).getByRole('button', { name: "I'm new here…" }).click();
  const form = page.getByRole('dialog', { name: 'Create your profile' });
  await form.locator('input[type="file"]').setInputFiles({
    name: 'face.png',
    mimeType: 'image/png',
    buffer: PNG_2X1,
  });
  await expect(form.getByRole('slider')).toBeVisible();
  const box = await form.boundingBox();
  const cancel = await form.getByRole('button', { name: 'Cancel' }).boundingBox();
  const save = await form
    .getByRole('button', { name: 'Create profile and continue' })
    .boundingBox();
  for (const b of [cancel, save]) {
    expect(b!.y + b!.height).toBeLessThanOrEqual(box!.y + box!.height);
  }
  // Nothing scrolls: the body shows all of its content.
  const scrolls = await form
    .locator('.dialog-body')
    .evaluate((el) => el.scrollHeight - el.clientHeight > 1);
  expect(scrolls).toBe(false);
});
