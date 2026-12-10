import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  EMPTY_CATALOG,
  MARKING_SCOPE_VERSION,
  applySpecialization,
  approximateMeasurer,
  parseSpec,
  type FormatInput,
  type FormatOutcome,
  type FormatResult,
  type Project,
} from '../../src/model';
import { createProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import {
  importSelection,
  previewImport,
  type FormatChoice,
  type ImportInFormatDeps,
} from '../../src/store/formatActions';
import { NOW, emptyProject } from '../model/fixtures';
import { viewOf } from './perspectiveHarness';
import {
  formatProject,
  markingFormatProject,
  FORMAT_SPEC_ID,
} from '../model/formatFixtures';

// The Import action (stage #2035, AF4, decisions 4 and 12): the checked result of a preview is applied to
// the current project through one store action, which is one undo entry, never runs the plugin again,
// refuses while the project is read-only (or in review) and leaves the created markings selected.

function setup(project: Project = formatProject(), options: { readOnly?: boolean } = {}) {
  let clock = 0;
  let next = 0;
  const store = createProjectStore({
    now: () => new Date(Date.parse(NOW) + ++clock * 1000).toISOString(),
  });
  const actions = createProjectActions(store, { newId: () => `id${++next}` });
  store.load(project, options);
  return { store, actions };
}

type Store = ReturnType<typeof createProjectStore>;

const project = (store: Store): Project => {
  if (!store.project.value) throw new Error('no project');
  return store.project.value;
};

const input = { project: { name: 'Demo' } };

/** The same project, apart from the time of the last change that the history stamps. */
const sameButTouched = (a: Project, b: Project): boolean =>
  JSON.stringify({ ...a, project: { ...a.project, updatedAt: '' } }) ===
  JSON.stringify({ ...b, project: { ...b.project, updatedAt: '' } });

const result: FormatResult = {
  operations: [
    {
      op: 'add_container',
      as: '$new',
      name: 'New',
      width: 200,
      height: 100,
      background: '#FFFFFF',
    },
    {
      op: 'create_marking',
      as: '$box',
      container: '$new',
      rect: { x: 0, y: 0, width: 50, height: 20 },
      annotation: { type: 'data-model/class', values: { name: 'A' } },
    },
    { op: 'create_arrow', from: 'm1', to: 'm4' },
    { op: 'update_annotation', annotation: 'a3', values: { name: 'Renamed' } },
  ],
  warnings: ['careful'],
};

describe('store: importFormat', () => {
  it('applies the result to the current project and reports what was created and changed', () => {
    const { store, actions } = setup();
    const before = project(store);
    const done = actions.importFormat(input, result);
    if (!done.ok) throw new Error(`expected success: ${JSON.stringify(done)}`);
    const after = project(store);
    expect(after.containers.length).toBe(before.containers.length + 1);
    expect(after.markings.length).toBe(before.markings.length + 1);
    expect(after.arrows.length).toBe(before.arrows.length + 1);
    expect(done.value.created.map((c) => c.kind).sort()).toEqual(['a', 'i', 'm', 'm']);
    expect(done.value.updated.map((c) => c.kind)).toEqual(['a']);
  });

  it('is one undo entry for the whole import: one undo restores the project before it', () => {
    const { store, actions } = setup();
    const before = project(store);
    actions.importFormat(input, result);
    expect(store.canUndo.value).toBe(true);
    expect(store.undo()).toBe(true);
    expect(sameButTouched(project(store), before)).toBe(true);
    // Only one entry was made: nothing else to undo.
    expect(store.canUndo.value).toBe(false);
  });

  it('redo applies it again, as it was', () => {
    const { store, actions } = setup();
    actions.importFormat(input, result);
    const imported = project(store);
    store.undo();
    expect(store.canRedo.value).toBe(true);
    expect(store.redo()).toBe(true);
    expect(sameButTouched(project(store), imported)).toBe(true);
    expect(store.canRedo.value).toBe(false);
  });

  it('is refused while the project is read-only, and changes nothing', () => {
    const { store, actions } = setup(formatProject(), { readOnly: true });
    const before = project(store);
    expect(actions.importFormat(input, result)).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(project(store)).toBe(before);
    expect(store.canUndo.value).toBe(false);
  });

  it('is refused while a proposal is in review', () => {
    const { store, actions } = setup();
    store.setReviewing('p1');
    expect(actions.importFormat(input, result)).toEqual({
      ok: false,
      error: 'reviewing',
    });
    expect(store.canUndo.value).toBe(false);
  });

  it('is refused with an "Only me" perspective open: what it creates lands in Main', () => {
    let open: string | null = 'V';
    const store = createProjectStore();
    const actions = createProjectActions(store, { perspective: () => open });
    const base = formatProject();
    store.load({
      ...base,
      perspectives: [viewOf(base, { root: 'C1', at: { x: 0, y: 0 } })],
    });
    expect(actions.importFormat(input, result)).toEqual({
      ok: false,
      error: 'principal-only',
    });
    open = null;
    expect(actions.importFormat(input, result).ok).toBe(true);
  });

  it('without a project there is nothing to import into', () => {
    const store = createProjectStore();
    const actions = createProjectActions(store);
    expect(actions.importFormat(input, result)).toEqual({
      ok: false,
      error: 'no-project',
    });
  });

  it('a result the rules refuse is all or nothing: the error at its operation, no undo entry', () => {
    const { store, actions } = setup();
    const before = project(store);
    const refused = actions.importFormat(input, {
      operations: [
        ...result.operations,
        { op: 'update_marking', marking: 'm2', locked: 'yes' },
      ],
    });
    expect(refused).toMatchObject({
      ok: false,
      error: 'format-apply',
      failure: { index: 4, code: 'plugin-output-invalid' },
    });
    expect(project(store)).toBe(before);
    expect(store.canUndo.value).toBe(false);
  });

  it('the page of the new containers is the open page', () => {
    const store = createProjectStore();
    const base = formatProject();
    const pageId = base.pages[0]!.id;
    const actions = createProjectActions(store, { page: () => pageId });
    store.load(base);
    const done = actions.importFormat(input, {
      operations: [
        {
          op: 'add_container',
          name: 'New',
          width: 200,
          height: 100,
          background: '#FFFFFF',
        },
      ],
    });
    expect(done.ok).toBe(true);
  });
});

describe('importSelection', () => {
  it('selects the created markings and arrows, not containers or annotations', () => {
    const { store, actions } = setup();
    const done = actions.importFormat(input, result);
    if (!done.ok) throw new Error('expected success');
    const selection = importSelection(project(store), done.value.created);
    expect(selection.map((s) => s.kind).sort()).toEqual(['arrow', 'marking']);
    expect(selection.every((s) => done.value.created.some((c) => c.id === s.id))).toBe(
      true,
    );
  });

  it('with only containers created, selects them', () => {
    const { store, actions } = setup();
    const done = actions.importFormat(input, { operations: [result.operations[0]!] });
    if (!done.ok) throw new Error('expected success');
    const selection = importSelection(project(store), done.value.created);
    expect(selection).toEqual([{ kind: 'image', id: done.value.created[0]!.id }]);
  });

  it('with only changes, the selection stays: nothing to select', () => {
    const { store, actions } = setup();
    const done = actions.importFormat(input, { operations: [result.operations[3]!] });
    if (!done.ok) throw new Error('expected success');
    expect(importSelection(project(store), done.value.created)).toEqual([]);
  });
});

// The plugin of the `format-library` fixture, run as it is (the app runs it in its sandbox): a line
// format whose `parse` creates the items it does not find by title and updates the ones it does.
describe('import and re-import with a real plugin', () => {
  const LIBRARY = join(process.cwd(), 'tests', 'fixtures', 'format-library');
  const plugin = readFileSync(join(LIBRARY, 'plugins', 'notes.js'), 'utf8');
  const parsed = parseSpec(
    JSON.parse(readFileSync(join(LIBRARY, 'format-library.spec.json'), 'utf8')),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const choice: FormatChoice = {
    ref: 'format-lib/notes',
    specId: 'format-lib',
    specName: 'Format library',
    formatId: 'notes',
    name: 'Notes',
    extension: 'txt',
    scope: 'project',
    plugin,
  };
  // Runs the plugin text in the test (the app's executor is the sandbox).
  const evalRunner = vi.fn(
    async (
      source: string,
      fn: string,
      args: readonly unknown[],
    ): Promise<FormatOutcome> => {
      const call = new Function(`${source}\nreturn ${fn};`)() as (
        ...a: unknown[]
      ) => unknown;
      return { ok: true, value: JSON.parse(JSON.stringify(call(...args))) };
    },
  );

  it('re-importing the same file creates nothing new, only changes', async () => {
    const base = applySpecialization(emptyProject(), parsed.spec, {
      newId: (() => {
        let n = 0;
        return () => `S${++n}`;
      })(),
    });
    const { store, actions } = setup(base);
    const deps = (): ImportInFormatDeps => ({
      flush: async () => ({ ok: true }),
      project: () => store.committed.value,
      run: evalRunner,
      catalog: () => EMPTY_CATALOG,
      measure: () => approximateMeasurer,
    });
    const text = 'Alpha\n  color=red\nBeta\n';
    const file = { name: 'n.txt', size: text.length, text: async () => text };

    const first = await previewImport(deps(), choice, file);
    if (!first.ok) throw new Error(`expected a preview: ${JSON.stringify(first.error)}`);
    expect(first.preview.created).toMatchObject({
      containers: 1,
      markings: 2,
      annotations: 2,
    });
    expect(actions.importFormat(first.preview.input, first.preview.result).ok).toBe(true);
    // The preview did not run the plugin again for Import: once for each preview.
    expect(evalRunner).toHaveBeenCalledTimes(1);
    const imported = project(store);

    const second = await previewImport(deps(), choice, file);
    if (!second.ok)
      throw new Error(`expected a preview: ${JSON.stringify(second.error)}`);
    expect(second.preview.created).toEqual({
      containers: 0,
      markings: 0,
      annotations: 0,
      arrows: 0,
    });
    expect(second.preview.updated.annotations).toBe(2);
    expect(project(store)).toBe(imported);
  });
});

// Scope `marking` (stage #4555, MX3, decision 13): Import asks for no target; `parse` gets `target: null`.
describe('previewImport, scope marking', () => {
  it('runs parse with target null, even when a container is passed', async () => {
    const base = formatProject();
    const project: Project = {
      ...base,
      specializations: base.specializations.map((s) =>
        s.spec === null || s.spec.id !== FORMAT_SPEC_ID
          ? s
          : {
              ...s,
              spec: {
                ...s.spec,
                formatVersion: MARKING_SCOPE_VERSION,
                fileFormats: [
                  ...(s.spec.fileFormats ?? []),
                  {
                    id: 'tree',
                    name: 'Tree',
                    extension: 'json',
                    plugin: 'plugins/tree.js',
                    contract: 1 as const,
                    scope: 'marking' as const,
                  },
                ],
              },
            },
      ),
    };
    const run = vi.fn(async (): Promise<FormatOutcome> => ({
      ok: true,
      value: { operations: [] },
    }));
    const choice: FormatChoice = {
      ref: 'data-model/tree',
      specId: FORMAT_SPEC_ID,
      specName: 'Data model',
      formatId: 'tree',
      name: 'Tree',
      extension: 'json',
      scope: 'marking',
      plugin: 'function parse() {}',
    };
    const file = { name: 't.json', size: 2, text: async () => '{}' };
    const outcome = await previewImport(
      {
        flush: async () => ({ ok: true }),
        project: () => project,
        run,
        catalog: () => EMPTY_CATALOG,
        measure: () => approximateMeasurer,
      },
      choice,
      file,
      'C1',
    );
    if (!outcome.ok) throw new Error('expected a preview');
    expect(outcome.preview.input.target).toBeNull();
    expect(outcome.preview.input.format.scope).toBe('marking');
  });
});

// Scope `marking` with a target (stage #3609, B3, decision 27): the preview takes the marking, `parse` gets
// `target: { container, marking }` and the checked result applies in one undo entry.
describe('previewImport, scope marking with a target', () => {
  const markingFormat = markingFormatProject;
  const choice: FormatChoice = {
    ref: 'data-model/tree',
    specId: FORMAT_SPEC_ID,
    specName: 'Data model',
    formatId: 'tree',
    name: 'Tree',
    extension: 'json',
    scope: 'marking',
    plugin: 'function parse() {}',
  };
  const file = { name: 't.json', size: 2, text: async () => '{}' };
  /** Updates the target's annotation and creates a marking in its container, citing what the input gives. */
  const update = async (
    _plugin: string,
    _fn: string,
    args: readonly unknown[],
  ): Promise<FormatOutcome> => {
    const input = args[1] as FormatInput;
    const target = input.target as { container: string; marking: string } | null;
    return {
      ok: true,
      value: {
        operations: [
          {
            op: 'update_annotation',
            annotation: input.annotations[0]!.ref,
            values: { name: 'Renamed' },
          },
          {
            op: 'create_marking',
            container: target?.container ?? input.containers[0]!.ref,
            rect: { x: 0, y: 0, width: 10, height: 10 },
            annotation: { type: 'data-model/class', values: { name: 'Added' } },
          },
        ],
      },
    };
  };
  const depsOf = (p: Project, runner = vi.fn(update)): ImportInFormatDeps => ({
    flush: async () => ({ ok: true }),
    project: () => p,
    run: runner,
    catalog: () => EMPTY_CATALOG,
    measure: () => approximateMeasurer,
  });

  it('runs parse with the marking as the target and its subtree', async () => {
    const p = markingFormat();
    const runner = vi.fn(update);
    const outcome = await previewImport(depsOf(p, runner), choice, file, null, 'M3');
    if (!outcome.ok) throw new Error('expected a preview');
    expect(outcome.preview.input.target).toEqual({
      container: expect.any(String),
      marking: expect.any(String),
    });
    expect(outcome.preview.input.markings).toHaveLength(1);
    expect(outcome.preview.updated.annotations).toBe(1);
    expect(outcome.preview.created.markings).toBe(1);
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it('Import applies the targeted preview in one undo entry', async () => {
    const p = markingFormat();
    const { store, actions } = setup(p);
    const outcome = await previewImport(depsOf(p), choice, file, null, 'M3');
    if (!outcome.ok) throw new Error('expected a preview');
    const before = project(store);
    expect(actions.importFormat(outcome.preview.input, outcome.preview.result).ok).toBe(
      true,
    );
    expect(project(store)).not.toBe(before);
    store.undo();
    expect(sameButTouched(project(store), before)).toBe(true);
  });

  it('"None" (no marking) runs with no target, as before', async () => {
    const p = markingFormat();
    for (const none of [null, undefined]) {
      const outcome = await previewImport(depsOf(p), choice, file, null, none);
      if (!outcome.ok) throw new Error('expected a preview');
      expect(outcome.preview.input.target).toBeNull();
    }
  });

  it('a marking the project no longer has is the error { kind: "marking" }, and the plugin does not run', async () => {
    const p = markingFormat();
    const runner = vi.fn(update);
    const outcome = await previewImport(depsOf(p, runner), choice, file, null, 'gone');
    expect(outcome).toEqual({ ok: false, error: { kind: 'marking' } });
    expect(runner).not.toHaveBeenCalled();
  });

  it('an arrow is not a marking: the same error', async () => {
    const outcome = await previewImport(
      depsOf(markingFormat()),
      choice,
      file,
      null,
      'R1',
    );
    expect(outcome).toEqual({ ok: false, error: { kind: 'marking' } });
  });

  it('a container or project format ignores the marking', async () => {
    const p = markingFormat();
    const other: FormatChoice = { ...choice, scope: 'project' };
    const outcome = await previewImport(depsOf(p), other, file, null, 'M3');
    if (!outcome.ok) throw new Error('expected a preview');
    expect(outcome.preview.input.target).toBeNull();
  });
});
