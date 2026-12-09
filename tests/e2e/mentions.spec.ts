import { expect, test, type Locator, type Page } from '@playwright/test';
import { ANA_EMAIL, BRUNO_EMAIL, mentionsFiles } from './mentionsFixture';

// Stage #4149, phase MN4: a person in the Owner field, a mention of Ana in the Summary and what is drawn and stored. FOLDER
// project (an OPFS folder plays the chosen one) with two people; the canvas draws `@Ana Souza` for the stored
// `@[ana@example.com]` and `mapping.json` keeps the email.

test.use({ viewport: { width: 1280, height: 860 } });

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

/** The `mapping.json` the session wrote into the OPFS folder. */
async function savedProject(page: Page): Promise<string> {
  return page.evaluate(async (folder) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(folder);
    const file = await (await dir.getFileHandle('mapping.json')).getFile();
    return file.text();
  }, FOLDER);
}

/** The canvas once two screenshots in a row are the same (the drawing has finished). */
async function settled(canvas: Locator): Promise<Buffer> {
  let last = await canvas.screenshot();
  for (let i = 0; i < 30; i++) {
    const next = await canvas.screenshot();
    if (next.equals(last)) return next;
    last = next;
  }
  return last;
}

test('Owner picks a person; Summary mentions Ana; the canvas draws @Name and mapping.json keeps the email', async ({
  page,
}) => {
  await openFolder(page);
  const details = page.getByRole('region', { name: 'Details' });
  const canvas = page.locator('.canvas-area canvas').first();

  // The Owner field: a person from the picker, shown as a chip with the current name.
  const owner = details.getByRole('group', { name: 'Owner' });
  await owner.getByRole('button', { name: 'Add person' }).click();
  await page.getByRole('option', { name: /Bruno Lima/ }).click();
  await expect(owner.locator('.mention-chip-name')).toHaveText('Bruno Lima');

  // What the canvas draws for plain text `@Ana Souza `, the reference for the mention below.
  const summary = details.getByRole('combobox', { name: 'Summary' });
  await summary.fill('Ping @Ana Souza ');
  await summary.press('Enter');
  const plain = await settled(canvas);

  // The same text through the mention: `@` and `a` open the people list, Enter picks, the next Enter saves.
  await summary.fill('');
  await summary.press('Enter');
  await summary.focus();
  await page.keyboard.type('Ping @a');
  await expect(page.getByRole('option', { name: /Ana Souza/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(summary).toHaveValue(`Ping @[${ANA_EMAIL}] `);
  await page.keyboard.press('Enter');

  // The canvas draws `@Ana Souza`: the very same pixels as the plain text.
  await expect
    .poll(async () => (await canvas.screenshot()).equals(plain), { timeout: 5000 })
    .toBe(true);

  // Unfocused, the field shows the chip with the name; the stored text is the email.
  await page.locator('main[data-canvas-area]').focus();
  await expect(details.locator('.mention-box-view .mention-chip')).toContainText(
    'Ana Souza',
  );

  await expect
    .poll(async () => {
      const saved = JSON.parse(await savedProject(page)) as {
        annotations: { values?: Record<string, unknown> }[];
      };
      return saved.annotations[0]?.values;
    })
    .toMatchObject({ summary: `Ping @[${ANA_EMAIL}] `, owner: BRUNO_EMAIL });
});

test('A reply that mentions Bruno stores @[email] in comments/<id>.json and draws the chip', async ({
  page,
}) => {
  await openFolder(page);
  await page.getByRole('button', { name: 'Comment', exact: true }).first().click();
  const box = await page.locator('.canvas-area canvas').first().boundingBox();
  if (!box) throw new Error('canvas has no box');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const composer = page.getByRole('textbox', { name: /Comment as Ana Souza/ });
  await expect(composer).toBeVisible();
  await composer.focus();

  // `@` and `bru` open the people list; Enter swaps the term for a chip with Bruno's name.
  await composer.pressSequentially('Please check @bru');
  await expect(page.getByRole('option', { name: /Bruno Lima/ })).toBeVisible();
  await composer.press('Enter');
  await expect(composer.locator('.mention-editor-chip')).toContainText('Bruno Lima');
  await composer.pressSequentially('thanks');
  await composer.press('Control+Enter');

  // The file keeps the email, never the name.
  await expect
    .poll(async () => {
      const texts = await page.evaluate(async (folder) => {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(folder);
        const comments = await dir.getDirectoryHandle('comments').catch(() => null);
        const out: string[] = [];
        if (!comments) return out;
        for await (const [name, handle] of comments.entries()) {
          if (handle.kind !== 'file' || !name.endsWith('.json')) continue;
          out.push(await (await (handle as FileSystemFileHandle).getFile()).text());
        }
        return out;
      }, FOLDER);
      return texts.join('\n');
    })
    .toContain(`Please check @[${BRUNO_EMAIL}] thanks`);

  // The sent message draws the chip with the current name.
  await expect(
    page.locator('.mention-chip', { hasText: 'Bruno Lima' }).first(),
  ).toBeVisible();
});
