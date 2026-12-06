import { expect, test, type Page } from '@playwright/test';
import {
  PROJECT_FOLDER,
  REPO_FOLDER,
  buildChangesFixture,
  installGitFixture,
  type GitFixture,
} from './gitFixture';

// Stage #4338, HC4: the Changes window of a History view over a real git repository with three
// pages (H1 three pages; H2 changes two pages and moves a container between them; H3 deletes a
// page and renames a layer). At 1280×720 and 900×720.

let fixture: GitFixture;
test.beforeAll(() => {
  fixture = buildChangesFixture();
});

const SIZES = [
  { width: 1280, height: 720 },
  { width: 900, height: 720 },
] as const;

async function diskMapping(page: Page): Promise<string> {
  return page.evaluate(
    async ([repo, project]) => {
      const root = await navigator.storage.getDirectory();
      const top = await root.getDirectoryHandle(repo as string);
      const dir = await top.getDirectoryHandle(project as string);
      return await (await (await dir.getFileHandle('mapping.json')).getFile()).text();
    },
    [REPO_FOLDER, PROJECT_FOLDER],
  );
}

async function openHistory(page: Page): Promise<void> {
  await installGitFixture(page, fixture);
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.locator('[data-strip-window="history"]').click();
  await page.getByRole('button', { name: 'Connect repository…' }).click();
  await expect(page.locator('[data-history-commits]')).toHaveAttribute(
    'data-history-commits',
    '3',
  );
}

const commit = (page: Page, subject: string) =>
  page
    .locator('[data-history-row]')
    .filter({ hasText: subject })
    .locator('[data-history-key]');
const changesWindow = (page: Page) => page.locator('[data-window="changes"]:visible');
const treeWindow = (page: Page) => page.locator('[data-window="tree"]:visible');
const host = (page: Page) => page.locator('.canvas-host[data-review-view]');
const group = (page: Page, name: string) =>
  changesWindow(page).locator('[data-changes-page]').filter({ hasText: name });

/** The count of each page group, by the page's name. */
async function groupCounts(page: Page): Promise<Record<string, string>> {
  return changesWindow(page)
    .locator('[data-changes-page]:not([data-changes-page="other"])')
    .evaluateAll((rows) =>
      Object.fromEntries(
        rows.map((row) => [
          row.querySelector('.changes-row-label')?.textContent ?? '',
          row.querySelector('.changes-row-count')?.textContent ?? '',
        ]),
      ),
    );
}

for (const size of SIZES) {
  test.describe(`${size.width}×${size.height}`, () => {
    test.use({ viewport: size });

    test('a commit opens the Changes window in place of the Tree, with the Page menu counts', async ({
      page,
    }) => {
      await openHistory(page);
      await expect(treeWindow(page)).toHaveCount(1);
      await commit(page, 'Change two pages').click();
      await expect(changesWindow(page)).toBeVisible();
      await expect(treeWindow(page)).toHaveCount(0);
      await expect(page.locator('[data-history-bar]')).toContainText('Viewing');
      // The header: the total, what is compared and the counts by kind.
      await expect(changesWindow(page).locator('[data-changes-head]')).toContainText(
        'against its parent',
      );
      const total = Number(
        (await changesWindow(page).locator('[data-changes-count]').textContent())?.match(
          /\d+/,
        )?.[0],
      );
      expect(total).toBeGreaterThan(1);
      // The groups and their counts are the Page menu's chips.
      const counts = await groupCounts(page);
      expect(Object.keys(counts)).toEqual(expect.arrayContaining(['Second']));
      await page.getByRole('button', { name: /^Page: / }).click();
      const chips = await page
        .locator('.page-row')
        .evaluateAll((rows) =>
          Object.fromEntries(
            rows.map((row) => [
              row.querySelector('.page-row-name, [class*="name"]')?.textContent ?? '',
              row.getAttribute('data-page-changes') ?? '',
            ]),
          ),
        );
      await page.keyboard.press('Escape');
      for (const [name, count] of Object.entries(counts)) {
        const chip = Object.entries(chips).find(([label]) => label.includes(name));
        expect(chip?.[1], `the Page menu chip of ${name}`).toBe(count);
      }
    });

    test('a row opens its page and selects the item', async ({ page }) => {
      await openHistory(page);
      await commit(page, 'Change two pages').click();
      await expect(host(page)).toHaveAttribute('data-review-view', 'after');
      await changesWindow(page)
        .locator('[data-change]')
        .filter({ hasText: 'Gate' })
        .first()
        .click();
      await expect(host(page)).toHaveAttribute('data-selection', /^marking /);
      await expect(page.getByRole('button', { name: /^Page: Page 1/ })).toBeVisible();
      // The move of the container is listed under both pages; a click selects the container.
      await changesWindow(page).locator('[data-row^="change:page:PG2:"]').first().click();
      await expect(host(page)).toHaveAttribute('data-selection', /^image /);
      await expect(host(page)).toHaveAttribute('data-review-view', 'after');
      // The commit view has no Both/Before/After group.
      await expect(page.getByRole('radio', { name: 'Both' })).toHaveCount(0);
    });

    test("a deleted page's row switches to Before, and Back to the project brings the Tree back", async ({
      page,
    }) => {
      await openHistory(page);
      const before = await diskMapping(page);
      await commit(page, 'Delete a page').click();
      await expect(changesWindow(page)).toBeVisible();
      // The deleted page is listed after the others, tagged; Other changes (the layer) is last.
      const pages = changesWindow(page).locator('[data-changes-page]');
      await expect(pages.last()).toHaveAttribute('data-changes-page', 'other');
      await expect(group(page, 'Third')).toContainText('Deleted');
      await expect(host(page)).toHaveAttribute('data-review-view', 'after');
      await changesWindow(page).locator('[data-row^="change:page:PG3:"]').first().click();
      await expect(host(page)).toHaveAttribute('data-review-view', 'before');
      await expect(page.locator('[data-history-before]')).toContainText(
        'Showing the version before this commit',
      );
      // Findings 2.7 and 2.8 of #4338: the page name and the bar's text are never cut, and the
      // note's sentence gives way with an ellipsis, its full text in a `title`.
      const cut = await page.evaluate(() => {
        const shown = (el: Element) => (el as HTMLElement).offsetWidth > 0;
        const text = [...document.querySelectorAll('.history-bar-text')].find(shown);
        const name = [...document.querySelectorAll('.page-trigger-name')].find(shown);
        const note = [...document.querySelectorAll('.history-bar-note-text')].find(shown);
        const over = (el: Element | undefined) =>
          el ? (el as HTMLElement).scrollWidth - (el as HTMLElement).clientWidth : -1;
        return {
          text: over(text),
          name: over(name),
          noteTitle: note?.getAttribute('title'),
        };
      });
      expect(cut.text).toBeLessThanOrEqual(1);
      expect(cut.name).toBeLessThanOrEqual(0);
      expect(cut.noteTitle).toBe('Showing the version before this commit');
      await page.getByRole('button', { name: 'Show this commit' }).click();
      await expect(host(page)).toHaveAttribute('data-review-view', 'after');
      // Other changes only selects.
      await changesWindow(page).locator('[data-row^="change:other:"]').first().click();
      await expect(host(page)).toHaveAttribute('data-review-view', 'after');
      // Back to the project: the Tree is back, there is no Changes button, nothing was written.
      await page.getByRole('button', { name: 'Back to the project' }).click();
      await expect(page.locator('[data-history-view]')).toHaveCount(0);
      await expect(treeWindow(page)).toBeVisible();
      await expect(page.locator('[data-window="changes"]')).toHaveCount(0);
      await expect(page.locator('[data-strip-window="changes"]')).toHaveCount(0);
      expect(await diskMapping(page)).toBe(before);
    });
  });
}
