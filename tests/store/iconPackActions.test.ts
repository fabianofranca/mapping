import { describe, expect, it } from 'vitest';
import type { Project } from '../../src/model';
import { createProjectStore, type ProjectStore } from '../../src/store/history';
import {
  convertSvgFiles,
  iconPackIdFor,
  type SvgSource,
} from '../../src/store/iconPackActions';
import { createProjectActions } from '../../src/store/project';
import { testCatalog } from '../model/componentFixtures';
import { emptyProject } from '../model/fixtures';

// Icon pack actions (stage #4147, TS8, decisions 14 and 31): create, rename, add and remove icons, delete, and the
// SVG import that feeds them. Each action is exactly one undo entry.

const CHECK =
  '<svg viewBox="0 0 24 24"><path d="M5 12l5 5L20 7" fill="none" stroke="#000000"/></svg>';
const PLUS =
  '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" fill="none" stroke="#000000"/></svg>';

function setup(initial: Project = emptyProject()) {
  const store = createProjectStore({ now: () => '2026-10-01T00:00:00.000Z' });
  let n = 0;
  const actions = createProjectActions(store, {
    newId: () => `N${++n}`,
    components: () => testCatalog(),
  });
  store.load(initial);
  return { store, actions };
}

const current = (store: ProjectStore): Project => store.project.value as Project;

function undoDepth(store: ProjectStore): number {
  let depth = 0;
  while (store.undo()) depth++;
  for (let i = 0; i < depth; i++) store.redo();
  return depth;
}

function iconsOf(files: readonly SvgSource[]) {
  const converted = convertSvgFiles(files);
  if (converted.set === null) throw new Error('no icons');
  return converted.set;
}

describe('convertSvgFiles — the converter errors per file', () => {
  it('names each icon after its file and gathers them in one icons file', () => {
    const result = convertSvgFiles([
      { file: 'Check Mark.svg', text: CHECK },
      { file: 'plus.svg', text: PLUS },
    ]);
    expect(result.errors).toEqual([]);
    expect(result.added).toEqual(['check-mark', 'plus']);
    expect(Object.keys(result.set?.icons ?? {})).toEqual(['check-mark', 'plus']);
  });

  it('lists the error of a bad file and keeps the good ones', () => {
    const result = convertSvgFiles([
      { file: 'ok.svg', text: CHECK },
      { file: 'broken.svg', text: '<svg><oops' },
      { file: 'text.svg', text: '<svg viewBox="0 0 24 24"><text>a</text></svg>' },
    ]);
    expect(result.added).toEqual(['ok']);
    expect(result.errors.map((e) => e.file)).toEqual(['broken.svg', 'text.svg']);
    expect(result.errors.every((e) => e.message !== '')).toBe(true);
  });

  it('refuses a second file that gives the same name', () => {
    const result = convertSvgFiles([
      { file: 'a b.svg', text: CHECK },
      { file: 'a-b.svg', text: PLUS },
    ]);
    expect(result.added).toEqual(['a-b']);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.file).toBe('a-b.svg');
  });

  it('gives no icons file when every file fails, and reports a file read problem', () => {
    const result = convertSvgFiles([
      { file: 'x.svg', text: 'nope' },
      { file: 'y.svg', text: null, problem: 'could not be read' },
    ]);
    expect(result.set).toBeNull();
    expect(result.errors.map((e) => e.file)).toEqual(['x.svg', 'y.svg']);
  });
});

describe('iconPackIdFor', () => {
  it('slugs the name and keeps it unique among the packs', () => {
    expect(iconPackIdFor('Brand Icons', [])).toBe('brand-icons');
    expect(iconPackIdFor('  ¡¡¡ ', [])).toBe('pack');
    expect(iconPackIdFor('Brand', ['brand', 'brand-2'])).toBe('brand-3');
  });
});

describe('icon pack actions — one undo entry each', () => {
  it('createIconPack adds the pack with its icons and returns its id', () => {
    const { store, actions } = setup();
    const set = iconsOf([{ file: 'check.svg', text: CHECK }]);
    const result = actions.createIconPack('Brand', set);
    expect(result).toEqual({ ok: true, value: 'brand' });
    const pack = current(store).iconPacks?.[0];
    expect(pack).toMatchObject({ id: 'brand', name: 'Brand', file: 'icons/brand.json' });
    expect(Object.keys(pack?.icons?.icons ?? {})).toEqual(['check']);
    expect(undoDepth(store)).toBe(1);
  });

  it('createIconPack refuses a name that is empty or taken, writing nothing', () => {
    const { store, actions } = setup();
    const set = iconsOf([{ file: 'check.svg', text: CHECK }]);
    actions.createIconPack('Brand', set);
    expect(actions.createIconPack('brand', set)).toMatchObject({
      ok: false,
      error: 'icon-pack-name-taken',
    });
    expect(actions.createIconPack(' ', set)).toMatchObject({
      ok: false,
      error: 'icon-pack-name-empty',
    });
    expect(undoDepth(store)).toBe(1);
  });

  it('renameIconPack, addIconPackIcons, removeIconPackIcons and deleteIconPack are one entry each', () => {
    const { store, actions } = setup();
    actions.createIconPack('Brand', iconsOf([{ file: 'check.svg', text: CHECK }]));
    expect(actions.renameIconPack('brand', 'Logos').ok).toBe(true);
    expect(current(store).iconPacks?.[0]?.name).toBe('Logos');
    expect(
      actions.addIconPackIcons('brand', iconsOf([{ file: 'plus.svg', text: PLUS }])).ok,
    ).toBe(true);
    expect(Object.keys(current(store).iconPacks?.[0]?.icons?.icons ?? {})).toEqual([
      'check',
      'plus',
    ]);
    expect(actions.removeIconPackIcons('brand', ['check']).ok).toBe(true);
    expect(Object.keys(current(store).iconPacks?.[0]?.icons?.icons ?? {})).toEqual([
      'plus',
    ]);
    // The last icon cannot go: delete the pack instead.
    expect(actions.removeIconPackIcons('brand', ['plus'])).toMatchObject({
      ok: false,
      error: 'invalid-icon-pack',
    });
    expect(actions.deleteIconPack('brand').ok).toBe(true);
    expect(current(store).iconPacks).toBeUndefined();
    // create, rename, add, remove, delete
    expect(undoDepth(store)).toBe(5);
    store.undo();
    expect(current(store).iconPacks?.[0]?.id).toBe('brand');
  });
});
