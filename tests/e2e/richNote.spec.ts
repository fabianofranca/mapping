import { expect, test, type Locator, type Page } from '@playwright/test';
import { createProject, drag, enterEdit, exportMapping, setMode } from './helpers';

// Rich Note (stage #4150, RN4/RN5): the bundled notes library's `note` has a Type and Theme look and a table of links. A link
// on the selected note opens in a new tab, and an arrow that touches a note is drawn dashed (the type's `arrows`).

/** Where the "Docs" link sits inside the light note, as fractions of the note fitted to the canvas (title, text, link). */
const LINK_AT = { x: 0.2, y: 0.58 };

/** Palette → Note: adds a note (selected) and waits for the canvas to draw it. */
async function addNote(page: Page, host: Locator): Promise<void> {
  const before = Number((await host.getAttribute('data-components')) ?? 0);
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page.getByRole('button', { name: 'Add to canvas: Note', exact: true }).click();
  await expect(host).toHaveAttribute('data-components', String(before + 1));
}

test('a link on the selected light note opens its address in a new tab', async ({
  page,
  context,
}) => {
  // The app has no network: the popup's navigation is answered here, so only the address is asserted.
  await context.route('https://example.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>docs</title>' }),
  );
  await createProject(page, 'Rich note');
  await enterEdit(page);
  const host = page.locator('.canvas-host');
  await addNote(page, host);

  // A new note is born empty (its title and text only show a placeholder): give it both, so the link sits where it did.
  await page.getByLabel('Title', { exact: true }).fill('Title');
  await page.getByLabel('Text', { exact: true }).fill('Write your comment here.');

  // The light look, in the Look group of Details.
  await page
    .getByRole('group', { name: 'Type' })
    .getByText('card', { exact: true })
    .click();
  await page
    .getByRole('group', { name: 'Theme' })
    .getByText('light', { exact: true })
    .click();

  // One link row, through the Table window.
  await page.getByRole('button', { name: 'Edit table' }).nth(1).click();
  const table = page.locator('[data-window="table"]');
  await table.getByRole('button', { name: '+ Row' }).click();
  await table.getByLabel('Label (Row 1)').fill('Docs');
  const address = table.getByLabel('Address (Row 1)');
  await address.fill('https://example.com/docs');
  await address.blur();
  await expect(host).toHaveAttribute('data-drawing-links', '1');

  // Fit the selected note so the link is big, then click it: `window.open(href, '_blank')` opens a tab.
  await page.getByRole('button', { name: 'Fit selection' }).click();
  // The scale: 2.2 before Fit selection left the minimap strip free (fix CL1, 1.4), 2.0167 now.
  await expect(host).toHaveAttribute(
    'data-viewport',
    /^-?\d+(\.\d+)? -?\d+(\.\d+)? 2\.0\d+$/,
  );
  const [x, y, width, height] = ((await host.getAttribute('data-selection-box')) ?? '')
    .split(' ')
    .map(Number);
  const box = await host.boundingBox();
  if (
    !box ||
    width === undefined ||
    height === undefined ||
    x === undefined ||
    y === undefined
  )
    throw new Error('the note has no selection box');
  const opened = context.waitForEvent('page');
  await page.mouse.click(box.x + x + width * LINK_AT.x, box.y + y + height * LINK_AT.y);
  const popup = await opened;
  await popup.waitForURL('https://example.com/docs');

  // The saved project holds the look and the link.
  const { mapping } = await exportMapping(page);
  const note = mapping.annotations.find((a) => a.type?.typeId === 'note');
  expect(note?.values).toMatchObject({
    noteType: 'card',
    theme: 'light',
    links: [{ label: 'Docs', address: 'https://example.com/docs' }],
  });
});

test('an arrow from a note to a marking is drawn dashed', async ({ page }) => {
  await createProject(page, 'Rich note');
  await enterEdit(page);
  const host = page.locator('.canvas-host');

  // A container with one marking.
  await page.getByRole('button', { name: 'New container' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Screen');
  await dialog.getByRole('button', { name: 'Create container' }).click();
  await expect(dialog).toBeHidden();
  await expect(host).toHaveAttribute('data-images', '1');
  await page.getByRole('button', { name: 'Fit all' }).click();
  const area = await host.boundingBox();
  if (!area) throw new Error('canvas has no size');
  await setMode(page, 'Draw');
  const from = { x: area.x + area.width * 0.4, y: area.y + area.height * 0.4 };
  await drag(page, from, { x: from.x + 80, y: from.y + 50 });
  await setMode(page, 'Navigate');

  // The note, selected, linked to that marking through Details.
  await addNote(page, host);
  await expect(host).toHaveAttribute('data-arrows', '0');
  await page.getByRole('button', { name: 'Link to…', exact: true }).click();
  const picker = page.getByRole('dialog', { name: /^Link .* to…$/ });
  await picker.getByRole('option').first().click();
  await expect(picker).toBeHidden();

  await expect(host).toHaveAttribute('data-arrows', '1');
  await expect(host).toHaveAttribute('data-arrows-dashed', '1');
});

test('a note with a "## " row and a variable value keeps them in the saved project', async ({
  page,
}) => {
  await createProject(page, 'Rich note');
  await enterEdit(page);
  const host = page.locator('.canvas-host');
  await addNote(page, host);
  await page
    .getByRole('group', { name: 'Type' })
    .getByText('card', { exact: true })
    .click();
  await page
    .getByRole('group', { name: 'Theme' })
    .getByText('light', { exact: true })
    .click();

  // The first table is the rows: a "## " key, then a key with a variable.
  await page.getByRole('button', { name: 'Edit table' }).first().click();
  const table = page.locator('[data-window="table"]');
  await table.getByRole('button', { name: '+ Row' }).click();
  await table.getByLabel('Key (Row 1)').fill('## Request');
  await table.getByRole('button', { name: '+ Row' }).click();
  await table.getByLabel('Key (Row 2)').fill('userId');
  await table.getByLabel('Value (Row 2)').fill('{userId}');
  await table.getByLabel('Value (Row 2)').blur();
  await expect(host).toHaveAttribute('data-components', '1');

  const { mapping } = await exportMapping(page);
  const note = mapping.annotations.find((a) => a.type?.typeId === 'note');
  expect(note?.values).toMatchObject({
    noteType: 'card',
    theme: 'light',
    rows: [{ key: '## Request' }, { key: 'userId', value: '{userId}' }],
  });
});
