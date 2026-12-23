import { expect, test, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import {
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  createTag,
  parseSpecText,
  serialize,
  setFieldValue,
  specFiles,
  type JsonValue,
  type Project,
} from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';
import {
  PROJECT_FOLDER,
  copyRepoToDisk,
  gitOn,
  installGitFixture,
  removeDisk,
  type FixtureFile,
  type GitFixture,
} from './gitFixture';

// Stage #5731, D4: a real merge over the merge-fields type, with a text, a date, a color, a tag and a number
// edited with their own controls, applied and committed: `mapping.json` holds the five values.

const NOW = '2026-11-20T12:00:00.000Z';
const LONG = 'a long text that goes well beyond the sixty characters of one line';

function baseProject(): Project {
  const parsed = parseSpecText(
    readFileSync('tests/fixtures/merge-fields/merge-fields.spec.json', 'utf8'),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const empty = projectWithLayer({
    id: '00000000-0000-4000-8000-000000005747',
    name: 'Fields',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Notes', color: '#1e88e5' },
  });
  let p = applySpecialization(empty, parsed.spec, { newId: () => 'LUI' });
  p = createMarking(p, {
    id: 'M1',
    containerId: null,
    name: 'Card',
    rect: { x: 0, y: 0, width: 200, height: 100 },
  });
  for (const [id, name] of [
    ['T1', 'one'],
    ['T2', 'two'],
    ['T3', 'three'],
  ] as const) {
    p = createTag(p, { id, set: 'topics', name, color: '#1E88E5' });
  }
  return addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LUI',
    type: { specId: 'merge-fields', typeId: 'all' },
  });
}

const withValues = (p: Project, values: Readonly<Record<string, JsonValue>>): Project =>
  Object.entries(values).reduce((q, [k, v]) => setFieldValue(q, 'A1', k, v), p);

function walk(dir: string, root: string, out: FixtureFile[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, root, out);
    else {
      out.push({
        path: relative(root, full).split('\\').join('/'),
        base64: readFileSync(full).toString('base64'),
      });
    }
  }
}

function buildFieldsMerge(): GitFixture {
  const base = withValues(baseProject(), { text: 'Card', count: 1 });
  const feature = withValues(base, {
    text: 'Feature card',
    count: 2,
    due: '2026-03-04',
    tint: '#D32F2F',
    topics: ['T1'],
  });
  const main = withValues(base, {
    text: 'Main card',
    count: 3,
    due: '2026-01-02',
    tint: '#1E88E5',
    topics: ['T2'],
  });
  const root = mkdtempSync(join(tmpdir(), 'mapping-fields-'));
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 'Ana',
    GIT_AUTHOR_EMAIL: 'ana@example.com',
    GIT_COMMITTER_NAME: 'Ana',
    GIT_COMMITTER_EMAIL: 'ana@example.com',
  };
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
  const commit = (message: string, doc: Project): string => {
    const project = join(root, PROJECT_FOLDER);
    for (const [path, text] of [
      ['mapping.json', serialize(doc)] as const,
      ...specFiles(doc),
    ]) {
      mkdirSync(dirname(join(project, path)), { recursive: true });
      writeFileSync(join(project, path), text);
    }
    git('add', '-A');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '-q', '-b', 'main');
    const hashes = [commit('First version', base)];
    git('switch', '-q', '-c', 'feature');
    hashes.push(commit('Feature', feature));
    git('switch', '-q', 'main');
    hashes.push(commit('Main', main));
    const files: FixtureFile[] = [];
    walk(root, root, files);
    return { files, hashes, working: serialize(main) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

let fixture: GitFixture;
test.beforeAll(() => {
  fixture = buildFieldsMerge();
});

const dialog = (page: Page) => page.getByRole('dialog');

/** The review's row of a field: the label, the value that will be used and the list below it. */
function fieldOf(page: Page, key: string): Locator {
  return page.locator(`[data-window="details"] [data-field="${key}"]`);
}

async function edit(
  page: Page,
  key: string,
  change: (editor: Locator) => Promise<void>,
): Promise<void> {
  const field = fieldOf(page, key);
  await field.getByRole('radio', { name: 'another value…' }).click();
  const editor = field.locator('[data-merge-edit]');
  await change(editor);
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(field.locator('[data-merge-value="edited"]')).toBeVisible();
}

test('a merge edited field by field with each control reaches mapping.json', async ({
  page,
}) => {
  await installGitFixture(page, fixture);
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.locator('[data-strip-window="history"]').click();
  await page.getByRole('button', { name: 'Connect repository…' }).click();
  await page.getByRole('button', { name: 'Merge branch…' }).click();
  await dialog(page).locator('[data-merge-branch="feature"]').click();
  await expect(dialog(page).locator('[data-merge-preview]')).toHaveAttribute(
    'data-merge-conflicts',
    '5',
  );
  await dialog(page).locator('[data-merge-prepare]').click();
  await expect(page.locator('[data-review-view]')).toBeVisible();

  // Typed past the length that opens the multi-line editor: the click on Save is not lost to a swap of shape.
  await edit(page, 'text', async (editor) => {
    await editor.locator('input').fill(LONG);
  });
  await edit(page, 'due', async (editor) => {
    const input = editor.locator('input');
    await expect(input).toBeFocused();
    // One segment of the filled date deleted: `change` comes with no value, which is not a cleared date.
    for (const half of ['first', 'second']) {
      await input.press('Delete');
      await expect(input, half).toHaveValue('');
      await expect(editor.getByRole('alert'), half).toContainText('Invalid value');
      await expect(editor.getByRole('button', { name: 'Save' }), half).toBeDisabled();
    }
    await input.fill('2026-05-06');
  });
  await edit(page, 'count', async (editor) => {
    const input = editor.locator('input');
    await expect(input).toBeFocused();
    await input.fill('abc');
    await expect(editor.getByRole('alert')).toContainText('Type a number');
    await expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled();
    await input.fill('7,5');
  });
  await edit(page, 'tint', async (editor) => {
    await editor.getByRole('button', { name: '#2E7D32' }).click();
  });
  await edit(page, 'topics', async (editor) => {
    const input = editor.getByRole('combobox');
    await expect(input).toHaveAttribute('placeholder', 'Search');
    await input.click();
    await editor.getByRole('option', { name: 'three' }).click();
  });

  await page.locator('[data-review-apply-commit]').click();
  await expect(page.locator('[data-commit-merge]')).toBeVisible();
  const box = dialog(page);
  await box.locator('[data-commit-message]').fill('Merge feature into main');
  await box.getByRole('textbox', { name: 'Name', exact: true }).fill('Ana');
  await box.getByRole('textbox', { name: 'Email', exact: true }).fill('ana@example.com');
  await box.getByRole('button', { name: 'Commit', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);

  const dir = await copyRepoToDisk(page);
  try {
    gitOn(dir, 'fsck', '--strict');
    const saved = JSON.parse(
      gitOn(dir, 'show', `HEAD:${PROJECT_FOLDER}/mapping.json`),
    ) as { annotations: { id: string; values: Record<string, unknown> }[] };
    const values = saved.annotations.find((a) => a.id === 'A1')?.values;
    expect(values?.text).toBe(LONG);
    expect(values?.due).toBe('2026-05-06');
    expect(values?.count).toBe(7.5);
    expect(values?.tint).toBe('#2E7D32');
    expect(values?.topics).toEqual(['T2', 'T3']);
  } finally {
    removeDisk(dir);
  }
});

// Stage #5731, CL1 (findings 1.2 and 3.4 to 3.7): at the smallest window nothing of the merge review is cut.
// The pt-BR texts are longer, so both languages are measured.
for (const locale of ['en-US', 'pt-BR']) {
  test(`at 900×720 the changes, the shortcuts and the progress bar fit (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 720 });
    await installGitFixture(page, fixture);
    await page.getByRole('button', { name: /Open folder/ }).click();
    await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
    await page.locator('[data-strip-window="history"]').click();
    await page.getByRole('button', { name: 'Connect repository…' }).click();
    await page.getByRole('button', { name: 'Merge branch…' }).click();
    await dialog(page).locator('[data-merge-branch="feature"]').click();
    await dialog(page).locator('[data-merge-prepare]').click();
    await expect(page.locator('[data-review-view]')).toBeVisible();
    await page.keyboard.press('Control+,');
    await dialog(page)
      .locator('select')
      .filter({ hasText: 'English (US)' })
      .selectOption(locale);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await page
      .locator('[data-window="changes"] [data-change] .changes-row-label')
      .first()
      .click();
    await expect(page.locator('[data-change-inline]')).toBeVisible();

    for (const part of ['.changes-list', '.review-footer', '.review-bar']) {
      const spill = await page
        .locator(part)
        .evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(spill, part).toBeLessThanOrEqual(0);
    }
    // Wider fonts (the CI runner's) need more room than this machine's: a narrower bar stands in for them.
    const squeezed = await page.locator('.review-bar').evaluate((el: HTMLElement) => {
      el.style.width = '840px';
      const spill = el.scrollWidth - el.clientWidth;
      el.style.width = '';
      return spill;
    });
    expect(squeezed, 'squeezed bar').toBeLessThanOrEqual(0);
    const bar = (await page.locator('.review-bar').boundingBox())!;
    for (const button of await page.locator('.review-bar button').all()) {
      const box = (await button.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(bar.x);
      expect(box.x + box.width).toBeLessThanOrEqual(bar.x + bar.width);
    }
    const badge = (await page.locator('.review-badge').boundingBox())!;
    const progress = (await page.locator('.review-bar .review-progress').boundingBox())!;
    expect(progress.x).toBeGreaterThanOrEqual(badge.x + badge.width);
  });
}
