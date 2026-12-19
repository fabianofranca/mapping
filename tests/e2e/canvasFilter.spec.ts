import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  createProject,
  drag,
  exportMapping,
  setMode,
  type Point,
  type Rect,
  enterEdit,
} from './helpers';

// Stage #3181, VE3: the canvas filter (the eye of the canvas bar and its "Show on canvas" panel).
// The canvas publishes on the container (`.canvas-host`) `data-arrows` and `data-components`, what
// it has already drawn. The View | Edit toggle is not in the bar yet: the spec runs in Edit.

/** Distance (screen px) from the link handle to the right edge of the marking (`LINK_HANDLE_OFFSET`). */
const LINK_HANDLE_OFFSET = 14;
/** Margin, in screen px, that the framing leaves around everything (`FIT_PADDING`). */
const FIT_PADDING = 24;

/** New container (Custom) with the given name, through the dialog. */
async function addContainer(page: Page, host: Locator, name: string): Promise<void> {
  const before = Number((await host.getAttribute('data-images')) ?? 0);
  await page.getByRole('button', { name: 'New container' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByRole('button', { name: 'Create container' }).click();
  await expect(dialog).toBeHidden();
  await expect(host).toHaveAttribute('data-images', String(before + 1));
}

/** Enquadrar tudo, esperando o canvas desenhar o enquadramento novo. */
async function fitAll(page: Page, host: Locator): Promise<void> {
  const before = Number((await host.getAttribute('data-fits')) ?? 0);
  await page.getByRole('button', { name: 'Fit all' }).click();
  await expect(host).toHaveAttribute('data-fits', String(before + 1));
}

/** Where each container is on screen, right after Fit all (the positions come from `mapping.json`). */
async function containerRects(page: Page, host: Locator): Promise<Map<string, Rect>> {
  const { mapping } = await exportMapping(page);
  const box = await host.boundingBox();
  if (!box) throw new Error('canvas sem tamanho');
  const canvas = mapping.containers.map((c) => ({
    id: c.id,
    x: c.placement.x,
    y: c.placement.y,
    width: c.width * c.placement.scale,
    height: c.height * c.placement.scale,
  }));
  const x0 = Math.min(...canvas.map((c) => c.x));
  const y0 = Math.min(...canvas.map((c) => c.y));
  const x1 = Math.max(...canvas.map((c) => c.x + c.width));
  const y1 = Math.max(...canvas.map((c) => c.y + c.height));
  const scale = Math.min(
    (box.width - 2 * FIT_PADDING) / (x1 - x0),
    (box.height - 2 * FIT_PADDING) / (y1 - y0),
  );
  const offsetX = box.x + box.width / 2 - ((x0 + x1) / 2) * scale;
  const offsetY = box.y + box.height / 2 - ((y0 + y1) / 2) * scale;
  return new Map(
    canvas.map((c) => [
      c.id,
      {
        x: offsetX + c.x * scale,
        y: offsetY + c.y * scale,
        width: c.width * scale,
        height: c.height * scale,
      },
    ]),
  );
}

/**
 * Two screens with one marking each, of the same size and at the same relative point of each screen:
 * returns the rectangle (screen px) of the two markings, in the order of the screens.
 */
async function twoMarkedScreens(page: Page, host: Locator): Promise<[Rect, Rect]> {
  for (const name of ['Tela A', 'Tela B']) await addContainer(page, host, name);
  await fitAll(page, host);
  const rects = [...(await containerRects(page, host)).values()];
  const marks: Rect[] = [];
  for (const screen of rects) {
    const mark = {
      x: screen.x + screen.width * 0.3,
      y: screen.y + screen.height * 0.3,
      width: screen.width * 0.25,
      height: screen.height * 0.2,
    };
    await setMode(page, 'Draw');
    await drag(
      page,
      { x: mark.x, y: mark.y },
      { x: mark.x + mark.width, y: mark.y + mark.height },
    );
    await setMode(page, 'Navigate');
    marks.push(mark);
  }
  const [first, second] = marks;
  if (!first || !second) throw new Error('no markings');
  return [first, second];
}

const centerOf = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

// Built-in notes library data ('Note', 'Notes' from libraries/notes)
const panel = (page: Page) => page.getByRole('dialog', { name: 'Show on canvas' });
const box = (page: Page, name: string) =>
  panel(page).getByRole('checkbox', { name, exact: false });
const eye = (page: Page) =>
  page.locator('.canvas-bar').getByRole('button', { name: 'Show on canvas' });

test('the eye filters the canvas: markings, a specialization and arrows, with the accent dot and the choice kept', async ({
  page,
}) => {
  await createProject(page, 'Filter');
  await enterEdit(page);
  const host = page.locator('.canvas-host');
  const [first, second] = await twoMarkedScreens(page, host);

  // An arrow between the two markings and a Note (a specialization with a drawing).
  await page.mouse.click(centerOf(first).x, centerOf(first).y);
  await drag(
    page,
    {
      x: first.x + first.width + LINK_HANDLE_OFFSET,
      y: first.y + first.height / 2,
    },
    centerOf(second),
  );
  await expect(host).toHaveAttribute('data-arrows', '1');
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page.getByRole('button', { name: 'Add to canvas: Note', exact: true }).click();
  await expect(host).toHaveAttribute('data-components', '1');

  // The eye is always enabled, has no dot while everything is checked and opens the panel.
  await expect(eye(page)).toBeEnabled();
  await expect(eye(page).locator('.icon-button-marked')).toHaveCount(0);
  await eye(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByRole('button')).toHaveCount(0);
  await expect(box(page, 'Markings')).toBeChecked();
  await expect(
    page.locator('.canvas-bar').getByRole('button', { name: 'Conversations' }),
  ).toHaveCount(0);

  // Markings unchecked: the markings go away and the eye gets the accent dot.
  await box(page, 'Markings').uncheck();
  await expect(eye(page).locator('.icon-button-marked')).toHaveCount(1);
  await expect(host).toHaveAttribute('data-arrows', '1');
  await box(page, 'Markings').check();
  await expect(eye(page).locator('.icon-button-marked')).toHaveCount(0);

  // The specialization's drawings unchecked: the drawing disappears.
  await box(page, 'Notes').uncheck();
  await expect(host).toHaveAttribute('data-components', '0');
  await expect(eye(page).locator('.icon-button-marked')).toHaveCount(1);
  await box(page, 'Notes').check();
  await expect(host).toHaveAttribute('data-components', '1');

  // Arrows unchecked: no arrows (the setting is not in Settings anymore).
  await box(page, 'Arrows').uncheck();
  await expect(host).toHaveAttribute('data-arrows', '0');
  await box(page, 'Notes').uncheck();

  // Esc closes the panel and gives the focus back to the eye.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(eye(page)).toBeFocused();

  // Nothing was saved by the filter; the choice comes back when the project is reopened.
  const { mapping } = await exportMapping(page);
  expect(mapping.markings.length).toBeGreaterThan(1);
  await page.getByRole('button', { name: /: project actions$/ }).click();
  await page.getByRole('menuitem', { name: 'Close project', exact: true }).click();
  await page.locator('[data-recent-open]').first().click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await expect(eye(page).locator('.icon-button-marked')).toHaveCount(1);
  await eye(page).click();
  await expect(box(page, 'Arrows')).not.toBeChecked();
  await expect(box(page, 'Notes')).not.toBeChecked();
});

test('Settings has no Show arrows switch', async ({ page }) => {
  await createProject(page, 'Settings');
  await enterEdit(page);
  await page.keyboard.press('Control+,');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: /Show arrows/ })).toHaveCount(0);
});
