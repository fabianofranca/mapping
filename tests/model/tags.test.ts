// The tags model (stage #5100, C1, decisions 25 to 28): the `tagSet` field type, the project's `tags`, the value of a
// `tagSet` field and the pure operations of `src/model/tags.ts`.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import {
  LAYER_PALETTE,
  ModelError,
  SPEC_FIELD_RESOURCES_FORMAT_VERSION,
  addTypedAnnotation,
  applySpecialization,
  assignTag,
  createMarking,
  createStyle,
  createTag,
  deleteTag,
  deserialize,
  getAnnotationIssues,
  mergeTags,
  parseSpecText,
  recolorTag,
  renameTag,
  serialize,
  setTagDescription,
  setTagIcon,
  tagUsage,
  tagUsageCounts,
  tagsOfSet,
  unassignTag,
  validateProject,
  type Project,
  type Spec,
} from '../../src/model';
import { emptyProject } from './fixtures';

const SPEC_ID = 'notes';
const LAYER = 'LNOTES';

function specText(version: number, edit?: (spec: Record<string, any>) => void): string {
  const spec: Record<string, any> = {
    format: 'mapping-spec',
    formatVersion: version,
    id: SPEC_ID,
    name: 'Notes',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'note',
            name: 'Note',
            fields: [
              { key: 'title', type: 'string' },
              { key: 'topics', type: 'tagSet', set: 'topics' },
              { key: 'areas', type: 'tagSet', set: 'areas' },
            ],
          },
        ],
      },
    ],
  };
  edit?.(spec);
  return JSON.stringify(spec);
}

function noteSpec(): Spec {
  const parsed = parseSpecText(specText(SPEC_FIELD_RESOURCES_FORMAT_VERSION));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

/** A project with two `note` annotations A1 and A2 (on M1 and M2). */
function baseProject(): Project {
  let p = applySpecialization(emptyProject(), noteSpec(), { newId: () => LAYER });
  for (const [m, a] of [
    ['M1', 'A1'],
    ['M2', 'A2'],
  ] as const) {
    p = createMarking(p, {
      id: m,
      containerId: null,
      rect: { x: 0, y: 0, width: 100, height: 50 },
    });
    p = addTypedAnnotation(p, {
      id: a,
      markingId: m,
      layerId: LAYER,
      type: { specId: SPEC_ID, typeId: 'note' },
    });
  }
  return p;
}

const withTags = (p: Project, tags: Project['tags']): Project => ({ ...p, tags });
const counter = (prefix: string) => {
  let n = 0;
  return () => `${prefix}${++n}`;
};
const valueOf = (p: Project, id: string, key = 'topics') =>
  p.annotations.find((a) => a.id === id)?.values?.[key];
const failure = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ModelError) return e.code;
    throw e;
  }
  return undefined;
};

describe('the tagSet spec type (decision 25)', () => {
  const errorsOf = (version: number, edit?: (spec: Record<string, any>) => void) => {
    const parsed = parseSpecText(specText(version, edit));
    return parsed.ok ? [] : parsed.errors;
  };
  const fields = (spec: Record<string, any>) =>
    spec.layers[0].annotationTypes[0].fields as Record<string, any>[];

  it('is valid at the format version of the field resources, and keeps its set', () => {
    expect(errorsOf(SPEC_FIELD_RESOURCES_FORMAT_VERSION)).toEqual([]);
    const field = noteSpec().layers[0]!.annotationTypes[0]!.fields[1]!;
    expect(field).toMatchObject({ type: 'tagSet', set: 'topics' });
  });

  it('is only allowed with that format version (the type and the set, at their paths)', () => {
    const errors = errorsOf(SPEC_FIELD_RESOURCES_FORMAT_VERSION - 1);
    const text = errors.join('\n');
    expect(text).toContain('fields[1].type');
    expect(text).toContain('fields[1].set');
    expect(text).toContain(`formatVersion ${SPEC_FIELD_RESOURCES_FORMAT_VERSION}`);
  });

  it('refuses a missing set and a set of the wrong shape (spec.tagSetKey)', () => {
    for (const set of [undefined, '', 'Topics', '-a', 'a b', 'a_b']) {
      const errors = errorsOf(SPEC_FIELD_RESOURCES_FORMAT_VERSION, (spec) => {
        const f = fields(spec)[1]!;
        if (set === undefined) delete f.set;
        else f.set = set;
      });
      expect(errors.join('\n')).toContain('set');
      expect(errors.length).toBeGreaterThan(0);
    }
    expect(
      errorsOf(SPEC_FIELD_RESOURCES_FORMAT_VERSION, (spec) => {
        fields(spec)[1]!.set = 'a1-b2';
      }),
    ).toEqual([]);
  });

  it('refuses a set on another type', () => {
    const errors = errorsOf(SPEC_FIELD_RESOURCES_FORMAT_VERSION, (spec) => {
      fields(spec)[0]!.set = 'topics';
    });
    expect(errors.join('\n')).toContain('fields[0].set');
  });

  it('refuses default, options, required, tags and appearance on a tagSet', () => {
    const edits: [string, unknown][] = [
      ['default', ['x']],
      ['options', ['a']],
      ['required', true],
      ['tags', 'owner'],
      ['appearance', true],
    ];
    for (const [key, value] of edits) {
      const errors = errorsOf(SPEC_FIELD_RESOURCES_FORMAT_VERSION, (spec) => {
        fields(spec)[1]![key] = value;
      });
      expect(errors.join('\n'), key).toContain(`fields[1].${key}`);
    }
  });

  it('is a top-level field only: a table column and an inner field of an object are refused', () => {
    const asColumn = errorsOf(SPEC_FIELD_RESOURCES_FORMAT_VERSION, (spec) => {
      fields(spec).push({
        key: 'rows',
        type: 'table',
        columns: [{ key: 'tag', type: 'tagSet', set: 'topics' }],
      });
    });
    expect(asColumn.join('\n')).toContain('fields[3].columns[0].type');
    const inObject = errorsOf(SPEC_FIELD_RESOURCES_FORMAT_VERSION, (spec) => {
      fields(spec).push({
        key: 'box',
        type: 'object',
        fields: [{ key: 'tag', type: 'tagSet', set: 'topics' }],
      });
    });
    expect(inObject.join('\n')).toContain('fields[3].fields[0].type');
  });

  it('a change to or from tagSet is a field-type change', () => {
    // exercised through the library versions in tests/model/specVersions.test.ts; here only the type name matters
    expect(noteSpec().layers[0]!.annotationTypes[0]!.fields[1]!.type).toBe('tagSet');
  });
});

describe('the project tags (decision 26)', () => {
  const base = baseProject();
  const tags = [
    { id: 'T1', set: 'topics', name: 'Urgent', color: '#D32F2F' },
    { id: 'T2', set: 'topics', name: 'Later', color: '#1976D2', icon: 'check' },
    {
      id: 'T3',
      set: 'areas',
      name: 'Urgent',
      color: '#388E3C',
      description: 'Same name, other set',
    },
  ];

  it('are absent when empty and written when there are some', () => {
    expect(JSON.parse(serialize(base))).not.toHaveProperty('tags');
    expect(JSON.parse(serialize(withTags(base, [])))).not.toHaveProperty('tags');
    expect(JSON.parse(serialize(withTags(base, tags)))).toHaveProperty('tags');
  });

  it('round-trip in a fixed key order, without the keys that are not set', () => {
    const text = serialize(withTags(base, tags));
    const written = JSON.parse(text).tags as Record<string, unknown>[];
    expect(Object.keys(written[0]!)).toEqual(['id', 'set', 'name', 'color']);
    expect(Object.keys(written[1]!)).toEqual(['id', 'set', 'name', 'color', 'icon']);
    expect(Object.keys(written[2]!)).toEqual([
      'id',
      'set',
      'name',
      'color',
      'description',
    ]);
    const read = deserialize(text);
    if (!read.ok) throw new Error(JSON.stringify(read.error));
    expect(read.project.tags).toEqual(tags);
    expect(serialize(read.project)).toBe(text);
  });

  it('read an empty list as absent', () => {
    const raw = JSON.parse(serialize(base));
    raw.tags = [];
    const read = deserialize(JSON.stringify(raw));
    if (!read.ok) throw new Error(JSON.stringify(read.error));
    expect(read.project.tags).toBeUndefined();
  });

  it('allow the same name in two sets and refuse it twice in one (without case)', () => {
    expect(validateProject(withTags(base, tags))).toEqual([]);
    const twice = withTags(base, [
      ...tags,
      { id: 'T4', set: 'topics', name: 'URGENT', color: '#000000' },
    ]);
    expect(validateProject(twice).map((i) => i.code)).toContain('tags-name');
  });

  it('refuse an empty or untrimmed name, a repeated id, a bad set and a bad color', () => {
    const codes = (bad: Project['tags']) =>
      validateProject(withTags(base, bad)).map((i) => i.code);
    expect(codes([{ id: 'T1', set: 'topics', name: ' ', color: '#D32F2F' }])).toContain(
      'tags-name',
    );
    expect(codes([{ id: 'T1', set: 'topics', name: ' a', color: '#D32F2F' }])).toContain(
      'tags-name',
    );
    expect(
      codes([
        { id: 'T1', set: 'topics', name: 'a', color: '#D32F2F' },
        { id: 'T1', set: 'topics', name: 'b', color: '#D32F2F' },
      ]),
    ).toContain('tags-id');
    expect(codes([{ id: 'T1', set: 'Bad Set', name: 'a', color: '#D32F2F' }])).toContain(
      'tags-set',
    );
    expect(codes([{ id: 'T1', set: 'topics', name: 'a', color: 'red' }])).toContain(
      'tags-color',
    );
    expect(
      codes([{ id: 'T1', set: 'topics', name: 'a', color: '#D32F2F', icon: 'a b' }]),
    ).toContain('tags-icon');
  });

  it('lists the tags of a set', () => {
    const p = withTags(base, tags);
    expect(tagsOfSet(p, 'topics').map((t) => t.id)).toEqual(['T1', 'T2']);
    expect(tagsOfSet(p, 'none')).toEqual([]);
  });
});

describe('the value of a tagSet field (decision 27)', () => {
  const tags = [
    { id: 'T1', set: 'topics', name: 'Urgent', color: '#D32F2F' },
    { id: 'T2', set: 'topics', name: 'Later', color: '#1976D2' },
    { id: 'T3', set: 'areas', name: 'Urgent', color: '#388E3C' },
  ];
  const setValue = (p: Project, value: unknown): Project => ({
    ...p,
    annotations: p.annotations.map((a) =>
      a.id === 'A1' ? { ...a, values: { ...a.values, topics: value as never } } : a,
    ),
  });
  const issues = (p: Project) => getAnnotationIssues(p, 'A1').map((i) => i.code);

  it('is a list of ids that are tags of the field set: no issue', () => {
    const p = setValue(withTags(baseProject(), tags), ['T2', 'T1']);
    expect(issues(p)).toEqual([]);
    expect(validateProject(p)).toEqual([]);
  });

  it('an empty list or no value is empty, not an issue', () => {
    expect(issues(setValue(withTags(baseProject(), tags), []))).toEqual([]);
    expect(issues(setValue(withTags(baseProject(), tags), null))).toEqual([]);
  });

  it('an id that is not a tag of the set stays stored and is the unknown-tag item', () => {
    // T3 is a tag of the set "areas", not of "topics".
    const p = setValue(withTags(baseProject(), tags), ['T1', 'T3', 'GONE']);
    expect(issues(p)).toEqual(['unknown-tag']);
    expect(valueOf(p, 'A1')).toEqual(['T1', 'T3', 'GONE']);
    expect(issues(setValue(baseProject(), ['T1']))).toEqual(['unknown-tag']);
  });

  it('a value that is not a list of distinct texts is invalid-value', () => {
    const p = withTags(baseProject(), tags);
    for (const bad of ['T1', 3, ['T1', 'T1'], ['T1', 2], [''], { a: 1 }]) {
      expect(issues(setValue(p, bad)), JSON.stringify(bad)).toEqual(['invalid-value']);
    }
  });
});

describe('the operations (decision 28)', () => {
  const ids = (p: Project) => tagsOfSet(p, 'topics').map((t) => t.id);

  it('create takes the first palette color no tag of the set uses, starting over when all are used', () => {
    let p = baseProject();
    const next = counter('T');
    for (let i = 0; i < LAYER_PALETTE.length; i++) {
      p = createTag(p, { set: 'topics', name: `tag ${i}`, id: next() });
      expect(tagsOfSet(p, 'topics')[i]!.color).toBe(LAYER_PALETTE[i]);
    }
    p = createTag(p, { set: 'topics', name: 'again', id: next() });
    expect(tagsOfSet(p, 'topics')[LAYER_PALETTE.length]!.color).toBe(LAYER_PALETTE[0]);
    // another set starts from the first color
    p = createTag(p, { set: 'areas', name: 'a', id: next() });
    expect(tagsOfSet(p, 'areas')[0]!.color).toBe(LAYER_PALETTE[0]);
  });

  it('create trims the name and refuses an empty name, a name in use and a bad set', () => {
    const p = createTag(baseProject(), { set: 'topics', name: '  Urgent ', id: 'T1' });
    expect(tagsOfSet(p, 'topics')[0]).toMatchObject({ id: 'T1', name: 'Urgent' });
    expect(failure(() => createTag(p, { set: 'topics', name: ' ', id: 'T2' }))).toBe(
      'tag-name-empty',
    );
    expect(failure(() => createTag(p, { set: 'topics', name: 'URGENT', id: 'T2' }))).toBe(
      'tag-name-taken',
    );
    expect(failure(() => createTag(p, { set: 'Bad Set', name: 'x', id: 'T2' }))).toBe(
      'invalid-name',
    );
    // the same name in another set is fine
    expect(failure(() => createTag(p, { set: 'areas', name: 'Urgent', id: 'T2' }))).toBe(
      undefined,
    );
  });

  it('assign adds an id once, in the order added, and unassign removes it and writes no empty list', () => {
    let p = createTag(baseProject(), { set: 'topics', name: 'a', id: 'T1' });
    p = createTag(p, { set: 'topics', name: 'b', id: 'T2' });
    p = assignTag(p, 'A1', 'topics', 'T2');
    p = assignTag(p, 'A1', 'topics', 'T1');
    p = assignTag(p, 'A1', 'topics', 'T2');
    expect(valueOf(p, 'A1')).toEqual(['T2', 'T1']);
    p = unassignTag(p, 'A1', 'topics', 'T2');
    expect(valueOf(p, 'A1')).toEqual(['T1']);
    p = unassignTag(p, 'A1', 'topics', 'T1');
    expect(p.annotations.find((a) => a.id === 'A1')?.values).not.toHaveProperty('topics');
  });

  it('assign refuses an unknown tag, a tag of another set and a field that is not a tagSet', () => {
    const p = createTag(baseProject(), { set: 'areas', name: 'a', id: 'T1' });
    expect(failure(() => assignTag(p, 'A1', 'topics', 'NOPE'))).toBe('unknown-tag');
    expect(failure(() => assignTag(p, 'A1', 'topics', 'T1'))).toBe('unknown-tag');
    expect(failure(() => assignTag(p, 'A1', 'title', 'T1'))).toBe('invalid-value');
    expect(failure(() => assignTag(p, 'A1', 'nope', 'T1'))).toBe('unknown-field');
  });

  it('assign keeps an unknown id already stored, and unassign can remove it', () => {
    let p = createTag(baseProject(), { set: 'topics', name: 'a', id: 'T1' });
    p = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'A1' ? { ...a, values: { ...a.values, topics: ['GONE'] } } : a,
      ),
    };
    p = assignTag(p, 'A1', 'topics', 'T1');
    expect(valueOf(p, 'A1')).toEqual(['GONE', 'T1']);
    expect(valueOf(unassignTag(p, 'A1', 'topics', 'GONE'), 'A1')).toEqual(['T1']);
  });

  it('rename keeps the id and the markings, and trims', () => {
    let p = createTag(baseProject(), { set: 'topics', name: 'a', id: 'T1' });
    p = assignTag(p, 'A1', 'topics', 'T1');
    p = renameTag(p, 'T1', '  b ');
    expect(tagsOfSet(p, 'topics')[0]).toMatchObject({ id: 'T1', name: 'b' });
    expect(valueOf(p, 'A1')).toEqual(['T1']);
    expect(failure(() => renameTag(p, 'T1', ' '))).toBe('tag-name-empty');
    expect(failure(() => renameTag(p, 'NOPE', 'x'))).toBe('unknown-tag');
  });

  it('rename onto an existing name merges in one change, with no duplicates', () => {
    let p = createTag(baseProject(), { set: 'topics', name: 'Urgent', id: 'T1' });
    p = createTag(p, { set: 'topics', name: 'Late', id: 'T2' });
    p = assignTag(p, 'A1', 'topics', 'T2');
    p = assignTag(p, 'A2', 'topics', 'T1');
    p = assignTag(p, 'A2', 'topics', 'T2');
    const merged = renameTag(p, 'T2', 'urgent');
    expect(ids(merged)).toEqual(['T1']);
    expect(valueOf(merged, 'A1')).toEqual(['T1']);
    expect(valueOf(merged, 'A2')).toEqual(['T1']);
    expect(validateProject(merged)).toEqual([]);
    // the same merge, asked directly
    expect(mergeTags(p, 'T2', 'T1')).toEqual(merged);
    // a different case of its own name only renames
    const own = renameTag(p, 'T1', 'URGENT');
    expect(ids(own)).toEqual(['T1', 'T2']);
    expect(tagsOfSet(own, 'topics')[0]!.name).toBe('URGENT');
  });

  it('a merge takes the place of the merged tag in the value and appends nothing', () => {
    let p = createTag(baseProject(), { set: 'topics', name: 'a', id: 'T1' });
    p = createTag(p, { set: 'topics', name: 'b', id: 'T2' });
    p = createTag(p, { set: 'topics', name: 'c', id: 'T3' });
    p = assignTag(p, 'A1', 'topics', 'T2');
    p = assignTag(p, 'A1', 'topics', 'T3');
    expect(valueOf(mergeTags(p, 'T2', 'T1'), 'A1')).toEqual(['T1', 'T3']);
  });

  it('merge refuses tags of different sets', () => {
    let p = createTag(baseProject(), { set: 'topics', name: 'a', id: 'T1' });
    p = createTag(p, { set: 'areas', name: 'a', id: 'T2' });
    expect(failure(() => mergeTags(p, 'T1', 'T2'))).toBe('invalid-arguments');
  });

  it('recolor, icon and description change one tag only, and clear with null', () => {
    let p = createTag(baseProject(), { set: 'topics', name: 'a', id: 'T1' });
    p = createTag(p, { set: 'topics', name: 'b', id: 'T2' });
    const before = tagsOfSet(p, 'topics')[1];
    p = recolorTag(p, 'T1', '#abcdef');
    p = setTagIcon(p, 'T1', 'check');
    p = setTagDescription(p, 'T1', '  why ');
    expect(tagsOfSet(p, 'topics')[0]).toEqual({
      id: 'T1',
      set: 'topics',
      name: 'a',
      color: '#ABCDEF',
      icon: 'check',
      description: 'why',
    });
    expect(tagsOfSet(p, 'topics')[1]).toEqual(before);
    p = setTagIcon(p, 'T1', null);
    p = setTagDescription(p, 'T1', '  ');
    expect(Object.keys(tagsOfSet(p, 'topics')[0]!)).toEqual([
      'id',
      'set',
      'name',
      'color',
    ]);
    expect(failure(() => recolorTag(p, 'T1', 'red'))).toBe('invalid-color');
    expect(failure(() => setTagIcon(p, 'T1', 'a b'))).toBe('invalid-value');
  });

  it('delete removes the tag from every value and the empty value', () => {
    let p = createTag(baseProject(), { set: 'topics', name: 'a', id: 'T1' });
    p = createTag(p, { set: 'topics', name: 'b', id: 'T2' });
    p = assignTag(p, 'A1', 'topics', 'T1');
    p = assignTag(p, 'A2', 'topics', 'T1');
    p = assignTag(p, 'A2', 'topics', 'T2');
    p = deleteTag(p, 'T1');
    expect(ids(p)).toEqual(['T2']);
    expect(p.annotations.find((a) => a.id === 'A1')?.values).not.toHaveProperty('topics');
    expect(valueOf(p, 'A2')).toEqual(['T2']);
    expect(validateProject(p)).toEqual([]);
    expect(deleteTag(p, 'T2').tags).toBeUndefined();
    expect(failure(() => deleteTag(p, 'NOPE'))).toBe('unknown-tag');
  });

  it('counts the annotations whose value holds the id', () => {
    let p = createTag(baseProject(), { set: 'topics', name: 'a', id: 'T1' });
    p = createTag(p, { set: 'topics', name: 'b', id: 'T2' });
    p = assignTag(p, 'A1', 'topics', 'T1');
    p = assignTag(p, 'A2', 'topics', 'T1');
    p = assignTag(p, 'A2', 'topics', 'T2');
    expect(tagUsage(p, 'T1')).toBe(2);
    expect(tagUsage(p, 'T2')).toBe(1);
    expect(tagUsage(p, 'NOPE')).toBe(0);
    expect(tagUsageCounts(p, 'topics')).toEqual({ T1: 2, T2: 1 });
  });
});

describe('a style never holds a tagSet (decision 25)', () => {
  it('createStyle refuses a tagSet value (style-tag-field)', () => {
    const p = createTag(baseProject(), { set: 'topics', name: 'a', id: 'T1' });
    expect(
      failure(() =>
        createStyle(p, {
          id: 'S1',
          type: { specId: SPEC_ID, typeId: 'note' },
          name: 'Style',
          values: { topics: ['T1'] },
        }),
      ),
    ).toBe('style-tag-field');
  });
});

describe('createTag ids', () => {
  it('refuses an empty id and an id another tag already has (duplicate-id)', () => {
    const p = createTag(baseProject(), { set: 'topics', name: 'a', id: 'T1' });
    expect(failure(() => createTag(p, { set: 'topics', name: 'b', id: 'T1' }))).toBe(
      'duplicate-id',
    );
    expect(failure(() => createTag(p, { set: 'topics', name: 'b', id: '' }))).toBe(
      'duplicate-id',
    );
  });
});
