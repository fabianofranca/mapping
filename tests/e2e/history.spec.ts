import { expect, test, type Page } from '@playwright/test';
import {
  PROJECT_FOLDER,
  REPO_FOLDER,
  buildGitFixture,
  buildPagesFixtureWithLater,
  installGitFixture,
  replaceGitFolder,
  type GitFixture,
} from './gitFixture';

// Stage #3219, GH4: the History window over a real git repository (built with `git`, packed with
// `git gc`, copied into an OPFS folder): connect, list, a snapshot, a comparison at Both,
// Uncommitted changes, and "Back to the project" with `mapping.json` untouched on disk.

let fixture: GitFixture;
let pagesFixture: GitFixture;
test.beforeAll(() => {
  fixture = buildGitFixture();
  pagesFixture = buildPagesFixtureWithLater();
});

const view = (page: Page) => page.locator('[data-history-view]').first();

async function diskMapping(page: Page): Promise<string> {
  return page.evaluate(
    async ([repo, project]) => {
      const root = await navigator.storage.getDirectory();
      const top = await root.getDirectoryHandle(repo as string);
      const dir = await top.getDirectoryHandle(project as string);
      for (let attempt = 0; ; attempt++) {
        try {
          return await (await (await dir.getFileHandle('mapping.json')).getFile()).text();
        } catch (error) {
          if (attempt >= 20) throw error;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
    },
    [REPO_FOLDER, PROJECT_FOLDER],
  );
}

async function openHistory(
  page: Page,
  repo: GitFixture = fixture,
  commits = 3,
): Promise<void> {
  await installGitFixture(page, repo);
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.locator('[data-strip-window="history"]').click();
  await page.getByRole('button', { name: 'Connect repository…' }).click();
  await expect(page.locator('[data-history-commits]')).toHaveAttribute(
    'data-history-commits',
    String(commits),
  );
}

const row = (page: Page, subject: string) =>
  page.locator('[data-history-row]').filter({ hasText: subject });

test('lists the commits that changed the folder, with Uncommitted changes on top', async ({
  page,
}) => {
  await openHistory(page);
  const rows = page.locator('[data-history-row]');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText('Uncommitted changes');
  await expect(rows.nth(1)).toContainText('Add banner');
  await expect(rows.nth(2)).toContainText('Rename and delete');
  await expect(rows.nth(3)).toContainText('First version');
  // The commit that touched only the README is not listed.
  await expect(page.locator('[data-history-list]')).not.toContainText('Readme only');
  await expect(row(page, 'Add banner')).toContainText('1 created');
  await expect(row(page, 'Rename and delete')).toContainText('1 changed, 1 removed');
  await expect(row(page, 'Add banner')).toContainText('Ana');
});

test('a commit opens read-only, and Back to the project leaves mapping.json untouched', async ({
  page,
}) => {
  await openHistory(page);
  const before = await diskMapping(page);
  await row(page, 'First version').locator('[data-history-key]').click();
  await expect(view(page)).toHaveAttribute('data-history-view', 'snapshot');
  await expect(page.locator('[data-history-bar]')).toContainText('Viewing');
  await expect(page.locator('[data-history-bar]')).toContainText('First version');
  await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Back to the project' }).click();
  await expect(page.locator('[data-history-view]')).toHaveCount(0);
  expect(await diskMapping(page)).toBe(before);
});

test('two commits compare at Both with no decision control', async ({ page }) => {
  await openHistory(page);
  await row(page, 'First version').locator('[data-history-key]').click();
  await row(page, 'Rename and delete')
    .locator('[data-history-key]')
    .click({ modifiers: ['Control'] });
  await expect(view(page)).toHaveAttribute('data-history-view', 'compare');
  await expect(page.locator('[data-history-bar]')).toContainText('Comparing');
  await expect(page.locator('[data-review-view]')).toHaveAttribute(
    'data-review-view',
    'both',
  );
  await expect(page.getByRole('button', { name: /^Accept/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Reject/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Apply accepted/ })).toHaveCount(0);
});

// Stage #4338, HC2: a tap on a commit opens its diff against its parent on the Proposed side, with no
// Both/Before/After selector; the History bar says when it shows the version before the commit.
const viewGroup = (page: Page) => page.getByRole('group', { name: 'Canvas view' });
const reviewSide = (page: Page) => page.locator('.canvas-host[data-review-view]');

test('a plain tap shows the commit at After, with no Both/Before/After group, and P reaches its Before', async ({
  page,
}) => {
  await openHistory(page);
  await row(page, 'Rename and delete').locator('[data-history-key]').click();
  await expect(view(page)).toHaveAttribute('data-history-view', 'snapshot');
  await expect(page.locator('[data-history-bar]')).toContainText('Viewing');
  await expect(reviewSide(page)).toHaveAttribute('data-review-view', 'after');
  await expect(viewGroup(page)).toHaveCount(0);
  await expect(page.locator('[data-history-before]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Accept/ })).toHaveCount(0);

  // P goes to the parent's side; the bar says so and Show this commit comes back to After.
  await page.keyboard.press('p');
  await expect(reviewSide(page)).toHaveAttribute('data-review-view', 'before');
  await expect(page.locator('[data-history-before]')).toContainText(
    'Showing the version before this commit',
  );
  await page.getByRole('button', { name: 'Show this commit' }).click();
  await expect(reviewSide(page)).toHaveAttribute('data-review-view', 'after');
  await expect(page.locator('[data-history-before]')).toHaveCount(0);

  // The restore is unchanged: it takes this commit.
  await expect(page.getByRole('button', { name: 'Restore this version' })).toBeEnabled();
  await page.getByRole('button', { name: 'Back to the project' }).click();
  await expect(page.locator('[data-history-view]')).toHaveCount(0);
});

test('a pair at Before survives a plain tap in between: the pair again is still Before', async ({
  page,
}) => {
  await openHistory(page);
  await row(page, 'First version').locator('[data-history-key]').click();
  await row(page, 'Rename and delete')
    .locator('[data-history-key]')
    .click({ modifiers: ['Control'] });
  await expect(view(page)).toHaveAttribute('data-history-view', 'compare');
  await expect(reviewSide(page)).toHaveAttribute('data-review-view', 'both');
  await viewGroup(page).getByRole('button', { name: 'Before' }).click();
  await expect(reviewSide(page)).toHaveAttribute('data-review-view', 'before');

  // A plain tap: the commit view, at After, with no group.
  await row(page, 'Add banner').locator('[data-history-key]').click();
  await expect(view(page)).toHaveAttribute('data-history-view', 'snapshot');
  await expect(reviewSide(page)).toHaveAttribute('data-review-view', 'after');
  await expect(viewGroup(page)).toHaveCount(0);

  // The pair again: still Before.
  await row(page, 'First version').locator('[data-history-key]').click();
  await row(page, 'Rename and delete')
    .locator('[data-history-key]')
    .click({ modifiers: ['Control'] });
  await expect(view(page)).toHaveAttribute('data-history-view', 'compare');
  await expect(reviewSide(page)).toHaveAttribute('data-review-view', 'before');
});

test('Changes in this commit and Uncommitted changes open a comparison', async ({
  page,
}) => {
  await openHistory(page);
  await row(page, 'Add banner')
    .getByRole('button', { name: /^Actions for/ })
    .click();
  await page.getByRole('menuitem', { name: 'Changes in this commit' }).click();
  await expect(view(page)).toHaveAttribute('data-history-view', 'compare');
  await expect(page.locator('[data-history-bar]')).toContainText('Comparing');
  await page.locator('[data-history-key="working"]').click();
  await expect(page.locator('[data-history-bar]')).toContainText('Uncommitted changes');
  await page.getByRole('button', { name: 'Back to the project' }).click();
  await expect(page.locator('[data-history-view]')).toHaveCount(0);
});

// Findings 7 and 8 (CL1): the History window's row and the comparison's breadcrumb never lose
// the text the person needs (author, date, hash; the selected item's name), light and dark, at
// 1280x720 and 900x720.
for (const theme of ['light', 'dark'] as const) {
  for (const size of [
    { width: 1280, height: 720 },
    { width: 900, height: 720 },
  ]) {
    test(`${theme} ${size.width}x${size.height}: the row's meta and the breadcrumb name are readable`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize(size);
      await openHistory(page);
      const first = row(page, 'Add banner');
      await first.getByRole('button', { name: /^Actions for/ }).click();
      await page.getByRole('menuitem', { name: 'Changes in this commit' }).click();
      await expect(view(page)).toHaveAttribute('data-history-view', 'compare');
      // The meta and the summary wrap: their text is never wider than the box.
      const cut = await page
        .locator('.history-row-meta:visible, .history-row-summary:visible')
        .evaluateAll((els) =>
          els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.className),
        );
      expect(cut).toEqual([]);
      // "Changes in this commit" selects the first changed item; its name keeps readable width.
      await expect(page.locator('.canvas-host[data-review-view]')).toHaveAttribute(
        'data-selection',
        /marking /,
      );
      const name = page.locator('.crumbs:visible .crumb-item:last-child .crumb-name');
      await expect(name).toBeVisible();
      const widths = await name.evaluate((el) => ({
        client: el.clientWidth,
        scroll: el.scrollWidth,
      }));
      // At least ~6 letters of the name stay, not the 1-15 px of the report (fonts differ a little by machine).
      expect(widths.client).toBeGreaterThanOrEqual(Math.min(widths.scroll, 40));
    });
  }
}

// Stage #3902, HK2: the History view keeps the page, zoom/pan and selection from one commit to the
// next, falls back (with a toast) where a commit lacks them, and comes back when a later one has them.
test('a plain tap keeps the page, zoom and selection; a commit without them falls back and the next tap comes back', async ({
  page,
}) => {
  await openHistory(page, pagesFixture);
  const host = page
    .getByRole('main', { name: 'Project canvas' })
    .locator('[data-history-view] .canvas-host, .canvas-host');
  const reading = async (): Promise<string> => {
    // The view after it stops changing: two equal readings in a row.
    let last = '';
    await expect
      .poll(
        async () => {
          const now = (await host.first().getAttribute('data-viewport')) ?? '';
          const same = now !== '' && now === last;
          last = now;
          return same;
        },
        { intervals: [150], timeout: 10_000 },
      )
      .toBe(true);
    return last;
  };

  // Rename banner: open the second page, select the banner and zoom in twice.
  await row(page, 'Rename banner').locator('[data-history-key]').click();
  await expect(view(page)).toHaveAttribute('data-history-view', 'snapshot');
  await page.getByRole('button', { name: /^Page:/ }).click();
  await page
    .getByRole('listbox', { name: 'Pages' })
    .getByRole('option', { name: /Second/ })
    .click();
  await expect(host.first()).toHaveAttribute('data-page', 'PG2');
  const canvas = page.getByRole('main', { name: 'Project canvas' });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas has no size');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(host.first()).toHaveAttribute('data-selection', 'marking M3');
  await page.keyboard.press('Control+=');
  await page.keyboard.press('Control+=');
  const zoomed = await reading();

  // A plain tap on the commit before it: the same page, view and selection, with no notice.
  await row(page, 'Second page').locator('[data-history-key]').click();
  await expect(page.locator('[data-history-bar]')).toContainText('Second page');
  await expect(host.first()).toHaveAttribute('data-page', 'PG2');
  await expect(host.first()).toHaveAttribute('data-selection', 'marking M3');
  await expect.poll(reading).toBe(zoomed);
  await expect(page.getByText('is not in this version')).toHaveCount(0);

  // The first commit has no second page: the first page opens, and the toast says so.
  await row(page, 'First version').locator('[data-history-key]').click();
  await expect(page.locator('[data-history-bar]')).toContainText('First version');
  await expect(host.first()).not.toHaveAttribute('data-page', 'PG2');
  await expect(
    page.getByText('The page Second is not in this version. The first page is open.'),
  ).toBeVisible();
  await expect(
    page.getByText('The selected item is not on this page in this version.'),
  ).toBeVisible();

  // The next tap on a commit that has them comes back to the page, the view and the selection.
  await row(page, 'Rename banner').locator('[data-history-key]').click();
  await expect(page.locator('[data-history-bar]')).toContainText('Rename banner');
  await expect(host.first()).toHaveAttribute('data-page', 'PG2');
  await expect(host.first()).toHaveAttribute('data-selection', 'marking M3');
  await expect.poll(reading).toBe(zoomed);

  // Back to the project: nothing was written to its folder.
  await page.getByRole('button', { name: 'Back to the project' }).click();
  await expect(page.locator('[data-history-view]')).toHaveCount(0);
});

// Stage #3229, GR3: "Restore this version" from the History view. One click writes the restore
// proposal and opens its review at Both; applying every change brings the project back to the commit.
test('restores an older commit: the review opens at Both, accept all and apply bring the disk back', async ({
  page,
}) => {
  await openHistory(page);
  const before = JSON.parse(await diskMapping(page)) as { revision: number };
  await row(page, 'First version').locator('[data-history-key]').click();
  await expect(view(page)).toHaveAttribute('data-history-view', 'snapshot');
  const bar = page.locator('[data-history-bar]');
  await expect(bar).toHaveAttribute('data-history-restore', 'idle');
  await bar.getByRole('button', { name: 'Restore this version' }).click();

  // The History view closes and the open project's review opens on the new proposal, at Both.
  await expect(page.locator('[data-history-view]')).toHaveCount(0);
  await expect(page.locator('[data-review-view]')).toHaveAttribute(
    'data-review-view',
    'both',
  );
  await expect(page.locator('.review-bar-title').first()).toContainText('Restore');
  // Nothing was written to the project before the person applies.
  expect(await diskMapping(page)).toContain('Gate 2');

  await page
    .getByRole('button', { name: /^Accept all changes/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: /^Apply accepted/ })
    .first()
    .click();
  await expect(page.getByText(/change\(s\) applied/).first()).toBeVisible();

  // The disk holds the commit's content, in one write.
  await expect
    .poll(async () => {
      const disk = await diskMapping(page);
      return (
        disk.includes('"Door"') &&
        disk.includes('"Handle"') &&
        !disk.includes('Banner') &&
        !disk.includes('Gate')
      );
    })
    .toBe(true);
  const after = JSON.parse(await diskMapping(page)) as { revision: number };
  expect(after.revision).toBeGreaterThan(before.revision);
});

test('restoring a comparison takes its Before side; Uncommitted changes restores HEAD', async ({
  page,
}) => {
  await openHistory(page);
  await page.locator('[data-history-key="working"]').click();
  await expect(view(page)).toHaveAttribute('data-history-view', 'compare');
  // The comparison is HEAD → Uncommitted changes: the button names HEAD's hash.
  const restore = page.locator('[data-history-bar]').getByRole('button', {
    name: /^Restore [0-9a-f]{7}$/,
  });
  await expect(restore).toBeVisible();
  await restore.click();
  await expect(page.locator('[data-history-view]')).toHaveCount(0);
  await expect(page.locator('[data-review-view]')).toHaveAttribute(
    'data-review-view',
    'both',
  );
  // Discarding the uncommitted rename goes through the review: "Gate 2" is one of its changes.
  await expect(page.getByText('Gate 2').first()).toBeVisible();
});

test('the row menu restores a commit, and Uncommitted changes has no restore', async ({
  page,
}) => {
  await openHistory(page);
  await expect(
    page.locator('[data-history-key="working"]').locator('xpath=ancestor::li'),
  ).not.toContainText('Restore');
  await row(page, 'First version')
    .getByRole('button', { name: /^Actions for/ })
    .click();
  await page.getByRole('menuitem', { name: 'Restore this version' }).click();
  await expect(page.locator('[data-review-view]')).toHaveAttribute(
    'data-review-view',
    'both',
  );
  await expect(page.locator('.review-bar-title').first()).toContainText('Restore');
});

test('restoring HEAD from a clean project says it is the same, with no restore review', async ({
  page,
}) => {
  await openHistory(page);
  // The project has an uncommitted rename, so restore the newest commit and apply it; restoring
  // the same commit again then finds nothing to change.
  await row(page, 'Add banner').locator('[data-history-key]').click();
  await page
    .locator('[data-history-bar]')
    .getByRole('button', { name: 'Restore this version' })
    .click();
  await page
    .getByRole('button', { name: /^Accept all changes/ })
    .first()
    .click();
  await page
    .getByRole('button', { name: /^Apply accepted/ })
    .first()
    .click();
  await expect(page.getByText(/change\(s\) applied/).first()).toBeVisible();
  // The ended restore review closes by itself (stage #5290, E1) and the restored notice takes over (E2).
  await expect(page.locator('[data-restored-notice]')).toBeVisible();

  // The review closed the bottom panel and gives History back open (#5731, decision 41).
  await expect(page.locator('[data-strip-window="history"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await row(page, 'Add banner').locator('[data-history-key]').click();
  const bar = page.locator('[data-history-bar]');
  await bar.getByRole('button', { name: 'Restore this version' }).click();
  await expect(bar).toHaveAttribute('data-history-restore', 'same');
  await expect(bar.getByRole('status')).toHaveText(
    'This version is the same as the project.',
  );
  // No restore review opened: the History view stays on its commit, whose own diff is at After.
  await expect(view(page)).toHaveAttribute('data-history-view', 'snapshot');
  await expect(page.locator('[data-review-view]')).toHaveAttribute(
    'data-review-view',
    'after',
  );
});

// Stage #3742, HR2: a commit and a `git gc` made in a shell while a snapshot is open. Refresh lists
// the new commit on top and the open snapshot still reads (it reopens on the new repository).
test('Refresh lists a new commit after a repack and keeps the open snapshot', async ({
  page,
}) => {
  await openHistory(page, pagesFixture);
  await row(page, 'Rename banner').locator('[data-history-key]').click();
  await expect(view(page)).toHaveAttribute('data-history-view', 'snapshot');
  await expect(page.locator('[data-history-bar]')).toContainText('Rename banner');
  const before = await diskMapping(page);

  await replaceGitFolder(page, pagesFixture.later as GitFixture);
  await page.locator('[data-history-refresh]').click();

  await expect(page.locator('[data-history-commits]')).toHaveAttribute(
    'data-history-commits',
    '4',
  );
  await expect(page.locator('[data-history-row]').first()).toContainText(
    'Rename banner again',
  );
  // No row reads unreadable, and the view stays on the snapshot it was showing.
  await expect(page.locator('[data-history-list]')).not.toContainText('unreadable');
  await expect(view(page)).toHaveAttribute('data-history-view', 'snapshot');
  await expect(page.locator('[data-history-bar]')).toContainText('Rename banner');
  // A row of the new repository opens too.
  await row(page, 'Second page').locator('[data-history-key]').click();
  await expect(page.locator('[data-history-bar]')).toContainText('Second page');
  await expect(view(page)).toHaveAttribute('data-history-view', 'snapshot');
  expect(await diskMapping(page)).toBe(before);
});

// Stage #3742, CL1: the History window's header and the keyboard focus around Refresh.
const historyHead = (page: Page) =>
  page.locator('[data-window="history"] .tool-window-head');

async function headHeight(page: Page): Promise<number> {
  const box = await historyHead(page).boundingBox();
  return box ? Math.round(box.height) : -1;
}

test('the header stays on one line at 900×720 (Details open, wider tab font), as at 1280×720', async ({
  page,
}) => {
  // 900 px with Tree, Layers and Details open: the window is the narrowest (360 px). The tabs
  // plus Refresh and Close fit with 8 px to spare, so a wider font on another machine (emulated
  // by a wide font) used to push Close to a second line.
  await page.setViewportSize({ width: 900, height: 720 });
  await openHistory(page);
  await page.locator('[data-strip-window="details"]').click();
  await expect(page.locator('[data-history-refresh]')).toBeVisible();
  const widen = () =>
    page.evaluate(() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        '.tool-window-tabs .tab { font-family: "DejaVu Sans", Verdana, sans-serif !important; letter-spacing: 0.4px !important; }',
      );
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    });
  await widen();
  const narrowBox = await historyHead(page).boundingBox();
  expect(Math.round(narrowBox!.width)).toBe(360);
  const narrow = await headHeight(page);
  const close = page.locator('[data-window="history"] .tool-window-head button').last();
  const closeBox = await close.boundingBox();
  expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(
    narrowBox!.y + narrowBox!.height,
  );
  await page.setViewportSize({ width: 1280, height: 720 });
  expect(narrow).toBe(await headHeight(page));
});

/** Breaks the repository on disk so the next reload fails (its pack file is gone). */
async function breakRepository(page: Page): Promise<void> {
  await page.evaluate(async (repo) => {
    const root = await navigator.storage.getDirectory();
    const top = await root.getDirectoryHandle(repo);
    const git = await top.getDirectoryHandle('.git');
    const objects = await git.getDirectoryHandle('objects');
    const pack = await objects.getDirectoryHandle('pack');
    for await (const [name] of (
      pack as unknown as { entries(): AsyncIterable<[string, unknown]> }
    ).entries())
      if (name.endsWith('.pack')) await pack.removeEntry(name);
  }, REPO_FOLDER);
}

test('focus is never on the body after Refresh fails, nor after Try again brings the rows back', async ({
  page,
}) => {
  await openHistory(page);
  const active = () => page.evaluate(() => document.activeElement?.tagName);
  await breakRepository(page);
  await page.locator('[data-history-refresh]').click();
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  expect(await active()).not.toBe('BODY');
  await expect(retry).toBeFocused();

  // Repaired: the rows return and the focus stays inside the History window.
  await replaceGitFolder(page, fixture);
  await retry.click();
  await expect(page.locator('[data-history-row]').first()).toBeVisible();
  expect(await active()).not.toBe('BODY');
  await expect(page.locator('[data-window="history"]')).toContainText('Add banner');
  expect(
    await page.evaluate(() =>
      document.querySelector('[data-window="history"]')?.contains(document.activeElement),
    ),
  ).toBe(true);
});
