import { expect, test, type Page } from '@playwright/test';
import { createProject, enterEdit } from './helpers';

// CL1.1 (stage #2798): the "Send to perspective…" menu of Details is a popover inside the panel's
// scrolling body; its last row must stay reachable (inside the panel's visible area) at the
// minimum window and at 1280 x 720.

const NAMES = ['Analytics', 'Billing', 'Checkout', 'Dashboard', 'Export'];

async function addPerspective(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: /^Perspective: / }).click();
  await page.getByRole('button', { name: 'New perspective…' }).click();
  const dialog = page.getByRole('dialog', { name: 'New perspective' });
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByLabel('Start from').selectOption({ label: 'Empty' });
  await dialog.getByRole('button', { name: 'Create perspective' }).click();
  await expect(dialog).toBeHidden();
}

for (const size of [
  { width: 1280, height: 720 },
  { width: 900, height: 720 },
]) {
  test(`the last row of "Send to perspective…" is inside the Details panel at ${size.width}x${size.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await createProject(page, 'Send menu');
    await enterEdit(page);
    await page.getByRole('button', { name: 'New container' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name', { exact: true }).fill('Screen A');
    await dialog.getByRole('button', { name: 'Create container' }).click();
    await expect(dialog).toBeHidden();
    for (const name of NAMES) await addPerspective(page, name);
    await page.getByRole('button', { name: /^Perspective: / }).click();
    await page.getByRole('option', { name: /^Full/ }).click();
    await page.getByRole('button', { name: 'Fit all' }).click();
    const canvas = page.locator('.canvas-host');
    const box = await canvas.boundingBox();
    if (!box) throw new Error('canvas has no size');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const send = page.getByRole('button', { name: 'Send to perspective…' });
    if ((await send.count()) === 0)
      await page.getByRole('button', { name: 'Details', exact: true }).click();
    await send.click();
    const rows = page.getByRole('menuitemcheckbox');
    await expect(rows).toHaveCount(NAMES.length + 1);
    const last = await rows.last().boundingBox();
    const body = await page
      .locator('.tool-window-body')
      .filter({ has: page.getByRole('button', { name: 'Send to perspective…' }) })
      .boundingBox();
    if (!last || !body) throw new Error('no boxes');
    expect(last.y + last.height).toBeLessThanOrEqual(body.y + body.height + 0.5);
    expect(last.y).toBeGreaterThanOrEqual(body.y - 0.5);
  });
}
