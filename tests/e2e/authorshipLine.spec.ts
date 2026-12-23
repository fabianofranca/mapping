import { expect, test, type Page } from '@playwright/test';
import { addContainer, createMarking, serialize } from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';
import { solidPng } from './png';
import { seedFolder, stubFolderPicker } from './projectFolder';

// Stage #5758, phase E1 (decisions 67 to 71): "Created by" and "Edited by" share one line of
// Details; the names stay while they fit, else only the face and the date, with the name on the
// face by mouse and by touch.

const NOW = '2026-10-09T12:00:00.000Z';
// The clock is fixed so the stamps print as "04/03", the date form of decisions 25 to 28: today,
// yesterday and other years print longer and may wrap at 360 px (#5838).
const CLOCK = '2026-10-09T12:00:00.000Z';
const AT = '2026-03-04T10:30:00.000Z';

const NAMES = {
  short: { created: 'Marina', edited: 'Bruno' },
  long: {
    created: 'Maria Fernanda Albuquerque de Vasconcelos',
    edited: 'Jonathan Guilherme Cavalcanti Figueiredo',
  },
} as const;
type Length = keyof typeof NAMES;

function projectJson(length: Length): string {
  let p = projectWithLayer({
    id: '00000000-0000-4000-8000-000000000e1a',
    name: 'Authors',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Layer', color: '#1e88e5' },
    firstPage: { id: 'PG1', name: 'Page 1' },
  });
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 400, height: 400 });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    name: 'Stamped',
    rect: { x: 20, y: 20, width: 100, height: 60 },
  });
  const by = (name: string) => ({
    by: { name, email: `${name[0]}@example.com` },
    at: AT,
  });
  return serialize({
    ...p,
    markings: p.markings.map((m) => ({
      ...m,
      created: by(NAMES[length].created),
      edited: by(NAMES[length].edited),
    })),
  });
}

/** Opens the project with Details `width` px wide and the marking selected. */
async function openDetails(
  page: Page,
  length: Length,
  width: number,
  locale: 'en-US' | 'pt-BR',
): Promise<void> {
  await page.clock.setFixedTime(CLOCK);
  await page.addInitScript(
    ([right, lang]) => {
      localStorage.setItem('mapping.locale', lang);
      localStorage.setItem('mapping.toolWindows', JSON.stringify({ right }));
    },
    [width, locale] as const,
  );
  // Not `openFolderProject`: it looks for the English button.
  await stubFolderPicker(page, 'authorship-e2e');
  await page.goto('/');
  await seedFolder(
    page,
    'authorship-e2e',
    new Map<string, Uint8Array | string>([
      ['mapping.json', projectJson(length)],
      ['images/a.png', solidPng(400, 400)],
    ]),
  );
  await page.getByRole('button', { name: /Open folder|Abrir pasta/ }).click();
  await page.locator('.tree-row', { hasText: 'Stamped' }).first().click();
  await expect(page.locator('.authorship')).toBeVisible();
}

/** How many rows the parts take, and whether anything sticks out of the panel. */
const layout = (page: Page) =>
  page.locator('.authorship').evaluate((line) => {
    const rows = [...line.querySelectorAll('.authorship-row')].map((r) =>
      r.getBoundingClientRect(),
    );
    const box = line.getBoundingClientRect();
    return {
      lines: new Set(rows.map((r) => Math.round(r.top))).size,
      compact: line.classList.contains('is-compact'),
      overflow: rows.some((r) => r.right > box.right + 0.5),
    };
  });

/** Lines and form expected per panel width (decisions 24 to 28). */
const EXPECTED: Record<Length, Record<number, { lines: number; compact: boolean }>> = {
  short: {
    280: { lines: 2, compact: true },
    360: { lines: 1, compact: true },
    465: { lines: 1, compact: false },
    560: { lines: 1, compact: false },
  },
  long: {
    280: { lines: 2, compact: true },
    360: { lines: 1, compact: true },
    465: { lines: 1, compact: true },
    560: { lines: 1, compact: true },
  },
};

test.use({ viewport: { width: 1440, height: 900 } });

for (const locale of ['en-US', 'pt-BR'] as const) {
  for (const length of ['short', 'long'] as const) {
    for (const width of [280, 360, 465, 560]) {
      test(`${locale}, ${length} names, ${width} px: lines, form and no overflow`, async ({
        page,
      }) => {
        await openDetails(page, length, width, locale);
        await expect
          .poll(() => layout(page))
          .toEqual({ ...EXPECTED[length][width]!, overflow: false });
      });
    }
  }
}

test('the face shows the name by mouse in both forms', async ({ page }) => {
  await openDetails(page, 'short', 560, 'en-US');
  const tip = page.locator('.authorship .tooltip').first();
  await page.locator('.authorship .avatar').first().hover();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText('Marina');
});

test('the keyboard pins the name, and Esc closes it without clearing the selection', async ({
  page,
}) => {
  await openDetails(page, 'long', 360, 'en-US');
  const face = page.getByRole('button', { name: NAMES.long.created });
  await face.focus();
  await page.keyboard.press('Enter');
  await expect(face).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.authorship .tooltip').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(face).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.authorship')).toBeVisible();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('a tap on the face shows the name, and a second tap hides it', async ({
    page,
  }) => {
    await openDetails(page, 'long', 360, 'en-US');
    const face = page.getByRole('button', { name: NAMES.long.created });
    const tip = page.locator('.authorship .tooltip').first();
    await expect(tip).toBeHidden();
    await face.tap();
    await expect(tip).toBeVisible();
    await face.tap();
    await expect(tip).toBeHidden();
  });
});
