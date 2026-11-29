import { expect, test, type Locator, type Page } from '@playwright/test';
import { addImage, createProject } from './helpers';

// Wheel navigation (#2810, WH1): a plain wheel pans, Shift+wheel pans sideways, Ctrl/⌘+wheel zooms
// at the pointer (one 100 px click = ×1.25) and "Mouse wheel zooms" brings the wheel zoom back.

const view = async (host: Locator): Promise<number[]> => {
  const text = await host.getAttribute('data-viewport');
  return (text ?? '0 0 1').split(' ').map(Number);
};

const settled = async (host: Locator, before: number[]): Promise<number[]> => {
  await expect.poll(async () => (await view(host)).join(' ')).not.toBe(before.join(' '));
  return view(host);
};

const setWheelZooms = async (page: Page, on: boolean): Promise<void> => {
  await page.keyboard.press('Control+,');
  const box = page.getByRole('checkbox', { name: /Mouse wheel zooms/ });
  await box.setChecked(on);
  await page.keyboard.press('Escape');
};

test('the wheel pans, Ctrl+wheel zooms and the option brings the wheel zoom back', async ({
  page,
}) => {
  await createProject(page, 'Wheel');
  await addImage(page);
  const host = page.locator('.canvas-host');
  const rect = await host.boundingBox();
  if (!rect) throw new Error('no canvas');
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  await page.mouse.move(cx, cy);
  const start = await view(host);

  // A plain wheel pans vertically and never zooms.
  await page.mouse.wheel(0, 200);
  const panned = await settled(host, start);
  expect(panned[1]).toBeCloseTo(start[1]! - 200, 0);
  expect(panned[0]).toBeCloseTo(start[0]!, 0);
  expect(panned[2]).toBeCloseTo(start[2]!, 6);

  // Shift+wheel pans sideways.
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 200);
  await page.keyboard.up('Shift');
  const sideways = await settled(host, panned);
  expect(sideways[0]).toBeCloseTo(panned[0]! - 200, 0);
  expect(sideways[1]).toBeCloseTo(panned[1]!, 0);

  // Ctrl+wheel: one 100 px click zooms ×1.25 at the pointer.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  const zoomed = await settled(host, sideways);
  expect(zoomed[2]! / sideways[2]!).toBeCloseTo(1.25, 1);
  const pointerX = cx - rect.x;
  expect((pointerX - zoomed[0]!) / zoomed[2]!).toBeCloseTo(
    (pointerX - sideways[0]!) / sideways[2]!,
    0,
  );

  // With the option on, a plain wheel zooms; off again, it pans.
  await setWheelZooms(page, true);
  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -100);
  const byOption = await settled(host, zoomed);
  expect(byOption[2]).toBeGreaterThan(zoomed[2]!);
  await setWheelZooms(page, false);
  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, 200);
  const again = await settled(host, byOption);
  expect(again[2]).toBeCloseTo(byOption[2]!, 6);
  expect(again[1]).toBeCloseTo(byOption[1]! - 200, 0);
});
