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

// Stage #4752, phase B3 (R97.8a): Backspace on the space before a chip glues it to the text; the composer writes the
// space back, so the chip stays a mention on disk.
test('a chip glued to the text by Backspace is stored as a mention with a space before it (B3)', async ({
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

  await composer.pressSequentially('see @bru');
  await expect(page.getByRole('option', { name: /Bruno Lima/ })).toBeVisible();
  await composer.press('Enter');
  await expect(composer.locator('.mention-editor-chip')).toContainText('Bruno Lima');
  // The caret sits after the chip and its space: two steps left reach the chip, Backspace eats the space before it.
  await composer.press('ArrowLeft');
  await composer.press('ArrowLeft');
  await composer.press('Backspace');
  await composer.press('Control+Enter');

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
    .toContain(`see @[${BRUNO_EMAIL}]`);
  await expect(
    page.locator('.mention-chip', { hasText: 'Bruno Lima' }).first(),
  ).toBeVisible();
});

// Stage #4149, phase MN6: "Mentions to you". The folder was changed on disk while closed (a mention of Ana in the
// Summary of the card and a conversation by Bruno that mentions her): opening it lists both, "Mark all as seen" empties
// New and a later visit opens nothing.
const SENT = '2026-12-08T09:00:00.000Z';

function changedWhileClosed(): Map<string, string> {
  const files = mentionsFiles();
  const saved = JSON.parse(files.get('mapping.json') ?? '') as {
    annotations: { values?: Record<string, unknown> }[];
  };
  const card = saved.annotations[0];
  if (card === undefined) throw new Error('the fixture has no annotation');
  card.values = { ...card.values, summary: `Please check @[${ANA_EMAIL}]` };
  files.set('mapping.json', JSON.stringify(saved, null, 2));
  const thread = {
    format: 'mapping-thread',
    formatVersion: 1,
    id: 'c1',
    anchor: { kind: 'marking', id: 'M1' },
    createdAt: SENT,
    revision: 1,
    resolved: null,
    messages: [
      {
        id: 'm1',
        author: { kind: 'human', name: 'Bruno Lima', email: BRUNO_EMAIL },
        at: SENT,
        text: `Can you look, @[${ANA_EMAIL}]?`,
        proposal: null,
      },
    ],
  };
  files.set('comments/c1.json', JSON.stringify(thread, null, 2));
  return files;
}

async function openChangedFolder(page: Page, first: boolean): Promise<void> {
  const files = [...changedWhileClosed()].map(([path, data]) => ({
    path,
    data: [...Buffer.from(data)],
  }));
  await page.addInitScript(
    ([name, list, seed]) => {
      Reflect.set(window, 'showDirectoryPicker', async () => {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(name, { create: true });
        if (!seed) return dir;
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
    ['mentions-inbox-e2e', files, first] as const,
  );
  await page.goto('/');
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
}

test('opening a folder changed while closed lists the mention and the message; Mark all as seen silences the next visit', async ({
  page,
}) => {
  await openChangedFolder(page, true);
  await page
    .getByRole('dialog', { name: 'Who are you?' })
    .getByRole('button', { name: /Ana Souza/ })
    .click();

  const mentions = page.getByRole('dialog', { name: 'Mentions to you' });
  await expect(mentions).toBeVisible();
  const fresh = mentions.getByRole('list', { name: 'New' });
  await expect(fresh.getByRole('listitem')).toHaveCount(2);
  await expect(fresh.getByText(/Bruno Lima mentioned you in/)).toBeVisible();
  await expect(fresh.getByText(/^Mentioned in/)).toBeVisible();

  await mentions.getByRole('button', { name: 'Mark all as seen' }).click();
  await expect(mentions.getByRole('list', { name: 'New' })).toHaveCount(0);
  await expect(
    mentions.getByRole('list', { name: 'Earlier' }).getByRole('listitem'),
  ).toHaveCount(2);
  await mentions.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(mentions).toBeHidden();

  // Another visit: the device remembers who signs and what was seen, so nothing opens.
  await page.reload();
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a marking that mentions Ana keeps a ring on the canvas until it is selected (MN7)', async ({
  page,
}) => {
  await openChangedFolder(page, true);
  await page
    .getByRole('dialog', { name: 'Who are you?' })
    .getByRole('button', { name: /Ana Souza/ })
    .click();
  const mentions = page.getByRole('dialog', { name: 'Mentions to you' });
  await expect(mentions).toBeVisible();
  // Close keeps the items new: the ring stays.
  await mentions.getByRole('button', { name: 'Close', exact: true }).click();
  const host = page.locator('.canvas-host');
  await expect(host).toHaveAttribute('data-mention-rings', '1');

  // Selecting the marking sees its items: the ring goes on the next frame.
  await page
    .locator('.tree-label', { hasText: /Review card/ })
    .first()
    .click();
  await expect(host).toHaveAttribute('data-mention-rings', '0');
});

// Stage #4752, phase A1: the seen state survives a close. Ana sets herself as Owner and Watcher of the review card
// (the app's own operations: seen at once), the project is closed through the app, the files change on disk (the card's
// Summary and a message by Bruno mention her) and the same tab opens the folder again: only the two new things are New.
async function openSeededFolderOnce(page: Page): Promise<void> {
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
      // Seeds the folder on the first pick only: a later pick finds what the test left on disk.
      Reflect.set(window, 'showDirectoryPicker', async () => {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(name, { create: true });
        const seeded = await dir.getFileHandle('mapping.json').then(
          () => true,
          () => false,
        );
        if (seeded) return dir;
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
}

/** Rewrites files of the OPFS folder while the project is closed (Bruno edits the project on disk). */
async function writeOnDisk(page: Page, files: Map<string, string>): Promise<void> {
  const list = [...files].map(([path, data]) => ({ path, data }));
  await page.evaluate(
    async ([folder, items]) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(folder);
      for (const f of items) {
        const parts = f.path.split('/');
        let d = dir;
        for (const part of parts.slice(0, -1))
          d = await d.getDirectoryHandle(part, { create: true });
        const h = await d.getFileHandle(parts[parts.length - 1]!, { create: true });
        const w = await h.createWritable();
        await w.write(f.data);
        await w.close();
      }
    },
    [FOLDER, list] as const,
  );
}

test('what Ana saw survives closing and reopening in the same tab; only what changed on disk is new (A1)', async ({
  page,
}) => {
  await openSeededFolderOnce(page);
  await page
    .getByRole('dialog', { name: 'Who are you?' })
    .getByRole('button', { name: /Ana Souza/ })
    .click();
  await page
    .locator('.tree-label', { hasText: /Review card/ })
    .first()
    .click();

  // R97.5: Ana is the Owner and one of the Watchers of the card, through the app.
  const details = page.getByRole('region', { name: 'Details' });
  const owner = details.getByRole('group', { name: 'Owner' });
  await owner.getByRole('button', { name: 'Add person' }).click();
  await page.getByRole('option', { name: /Ana Souza/ }).click();
  await expect(owner.locator('.mention-chip-name')).toHaveText('Ana Souza');
  const watchers = details.getByRole('group', { name: 'Watchers' });
  await watchers.getByRole('button', { name: 'Add person' }).click();
  await page.getByRole('option', { name: /Ana Souza/ }).click();
  await expect(watchers.locator('.mention-chip-name')).toHaveText('Ana Souza');
  await expect
    .poll(async () => {
      const saved = JSON.parse(await savedProject(page)) as {
        annotations: { values?: Record<string, unknown> }[];
      };
      return saved.annotations[0]?.values;
    })
    .toMatchObject({ owner: ANA_EMAIL, watchers: [ANA_EMAIL] });

  // R97.9: close the project through the app; Bruno changes the files on disk.
  await page.getByRole('button', { name: /: project actions$/ }).click();
  await page.getByRole('menuitem', { name: 'Close project', exact: true }).click();
  await expect(page.getByRole('button', { name: /Open folder/ })).toBeVisible();
  const saved = JSON.parse(await savedProject(page)) as {
    annotations: { values?: Record<string, unknown> }[];
  };
  const card = saved.annotations[0];
  if (card === undefined) throw new Error('the project has no annotation');
  card.values = { ...card.values, summary: `Please check @[${ANA_EMAIL}]` };
  const changed = changedWhileClosed();
  await writeOnDisk(
    page,
    new Map([
      ['mapping.json', JSON.stringify(saved, null, 2)],
      ['comments/c1.json', changed.get('comments/c1.json') ?? ''],
    ]),
  );

  // R97.10: the same tab opens the folder again; Ana stays signed.
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  const mentions = page.getByRole('dialog', { name: 'Mentions to you' });
  await expect(mentions).toBeVisible();
  const fresh = mentions.getByRole('list', { name: 'New' });
  await expect(fresh.getByRole('listitem')).toHaveCount(2);
  await expect(fresh.getByText(/Bruno Lima mentioned you in/)).toBeVisible();
  await expect(fresh.getByText(/^Mentioned in/)).toBeVisible();
  // The Owner and Watchers rows stay in Earlier.
  await expect(
    mentions.getByRole('list', { name: 'Earlier' }).getByRole('listitem'),
  ).toHaveCount(2);
});
