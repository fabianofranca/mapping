import { expect, test } from '@playwright/test';
import { createProject, enterEdit } from './helpers';

// CL1 (#3682), F14: with the Marking tree and Details both open at 900 × 720, a Details label
// wraps between words, never in the middle of one ("Interaction" cut as "Interactio" / "n").

const LABELS = ['Interaction', 'Fixed width (dp)', 'Image (URL)'];

for (const scheme of ['light', 'dark'] as const) {
  test(`Details labels keep every word whole at 900 × 720 (${scheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 900, height: 720 });
    await createProject(page, 'Labels');
    await enterEdit(page);
    await page.getByRole('button', { name: 'New container' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name', { exact: true }).fill('Capture');
    await dialog.getByRole('button', { name: 'Create container' }).click();
    await expect(dialog).toBeHidden();
    const props = page.locator('.props').first();
    if (!(await props.isVisible()))
      await page.getByRole('button', { name: 'Details', exact: true }).click();
    await expect(props).toBeVisible();

    // A row shaped like a typed field: label, help icon and the field menu, cloned from a real
    // row that carries them, with the label text replaced.
    const widths = await props.evaluate((grid, labels) => {
      const out: { text: string; whole: boolean; lines: number }[] = [];
      for (const text of labels) {
        const row = document.createElement('div');
        row.className = grid.className;
        const cell = document.createElement('div');
        cell.className = 'props-label-cell';
        const label = document.createElement('label');
        label.className = 'props-label';
        label.textContent = text;
        const help = document.createElement('span');
        help.className = 'help-tip';
        const helpButton = document.createElement('button');
        helpButton.className = 'icon-button icon-button-sm help-tip-button';
        help.append(helpButton);
        const menu = document.createElement('span');
        menu.className = 'action-menu';
        const menuButton = document.createElement('button');
        menuButton.className = 'icon-button';
        menu.append(menuButton);
        cell.append(label, help, menu);
        row.append(cell);
        grid.after(row);
        const range = document.createRange();
        range.selectNodeContents(label);
        const rects = [...range.getClientRects()];
        const lineTops = new Set(rects.map((r) => Math.round(r.top)));
        // Whole words: the longest word at the label's font fits the label's own width.
        const probe = document.createElement('span');
        probe.style.font = getComputedStyle(label).font;
        probe.style.position = 'absolute';
        probe.style.whiteSpace = 'nowrap';
        probe.textContent = text.split(' ').sort((a, b) => b.length - a.length)[0] ?? '';
        document.body.append(probe);
        const word = probe.getBoundingClientRect().width;
        probe.remove();
        out.push({
          text,
          whole: word <= label.getBoundingClientRect().width + 0.5,
          lines: lineTops.size,
        });
        row.remove();
      }
      return out;
    }, LABELS);
    for (const w of widths) expect(w.whole, `${w.text} (${w.lines} lines)`).toBe(true);
  });
}
