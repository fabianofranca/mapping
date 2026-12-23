import { expect, test } from '@playwright/test';
import { enUS } from '../../src/i18n/en-US';
import { ptBR } from '../../src/i18n/pt-BR';
import { buildGitFixture, installGitFixture, type GitFixture } from './gitFixture';

// Bottom window (stage #5758, decisions 47 and 50): a title instead of tabs, in view with no
// action leaving the first line, in the narrowest layout and a wide one, in both languages.
// A project opened from a git folder, so that History is there too.

const SHOTS = process.env.LAYOUT_SHOTS ?? '';

let fixture: GitFixture;
test.beforeAll(() => {
  fixture = buildGitFixture();
});

const WINDOWS = [
  ['incomplete', 'incomplete.title'],
  ['proposals', 'proposals.title'],
  ['comments', 'comments.title'],
  ['history', 'history.title'],
  ['table', 'tableWindow.title'],
] as const;

for (const [lang, dict] of [
  ['en-US', enUS],
  ['pt-BR', ptBR],
] as const) {
  for (const width of [900, 1280]) {
    test(`bottom window headers at ${width} × 720 (${lang})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 });
      await page.addInitScript(
        (value) => localStorage.setItem('mapping.locale', value),
        lang,
      );
      await installGitFixture(page, fixture);
      await page.getByRole('button', { name: dict['home.openFolder'] }).click();
      await expect(page.locator('main[data-canvas-area]')).toBeVisible();
      // Tree and Details open: the bottom window gets as narrow as possible.
      for (const key of ['1', '3']) await page.keyboard.press(`Control+Shift+${key}`);

      for (const [id, key] of WINDOWS) {
        await page.locator(`[data-strip-window="${id}"]`).click();
        const win = page.locator(`[data-window="${id}"]`);
        const head = win.locator('.tool-window-head');
        const title = head.locator('h2.tool-window-title');
        await expect(title).toHaveText(dict[key]);
        await expect(title).toBeInViewport();
        await expect(win.getByRole('tab')).toHaveCount(0);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/head-${width}-${id}.png` });
        const { box, items } = await head.evaluate((el) => {
          const rect = (e: Element) => {
            const r = e.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
          };
          const shown = [...el.querySelectorAll('h2, button')].filter(
            (e) => e.getClientRects().length > 0,
          );
          return { box: rect(el), items: shown.map(rect) };
        });
        // One line: the header keeps its height, and everything stays inside it.
        expect(Math.round(box.bottom - box.top), id).toBe(32);
        expect(items.length, id).toBeGreaterThanOrEqual(2);
        for (const item of items) {
          expect(item.right - item.left, id).toBeGreaterThan(0);
          expect(item.left, id).toBeGreaterThanOrEqual(box.left);
          expect(item.right, id).toBeLessThanOrEqual(box.right);
          expect(item.top, id).toBeGreaterThanOrEqual(box.top);
          expect(item.bottom, id).toBeLessThanOrEqual(box.bottom);
        }
      }
    });
  }
}
