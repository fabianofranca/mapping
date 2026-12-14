import { describe, expect, it } from 'vitest';
import {
  entryOfChange,
  reviewEntries,
  tagSetLabel,
  type Change,
  type ChangeEntity,
  type Project,
} from '../../src/model';

// Stage #5229 (RV2), D3 and D21: a marking and its annotations are one entry named after the item,
// and the entry's kind is Novo / Alterado / Removido.

let n = 0;
function change(
  entity: ChangeEntity,
  kind: Change['kind'],
  entityId: string,
  extra: Partial<Change> = {},
): Change {
  n += 1;
  return {
    id: `c${n}`,
    kind,
    entity,
    entityId,
    imageId: null,
    markingId: null,
    field: null,
    from: null,
    to: null,
    ...extra,
  };
}

describe('reviewEntries', () => {
  it('a created marking and its annotation are one "new" entry', () => {
    const m = change('marking', 'create', 'M1', { imageId: 'I1', markingId: 'M1' });
    const a = change('annotation', 'create', 'A1', { imageId: 'I1', markingId: 'M1' });
    const entries = reviewEntries({ changes: [m, a] });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      key: 'item:M1',
      kind: 'new',
      markingId: 'M1',
      changeIds: [m.id, a.id],
    });
  });

  it('a removed marking is "removed"; a moved one with a field change is "changed"', () => {
    const gone = change('marking', 'remove', 'M1', { markingId: 'M1', imageId: 'I1' });
    const moved = change('marking', 'update', 'M2', {
      markingId: 'M2',
      imageId: 'I1',
      field: 'rect',
    });
    const field = change('annotation', 'update', 'A2', {
      markingId: 'M2',
      imageId: 'I1',
      field: 'values.title',
    });
    const entries = reviewEntries({ changes: [gone, moved, field] });
    expect(entries.map((e) => [e.key, e.kind])).toEqual([
      ['item:M1', 'removed'],
      ['item:M2', 'changed'],
    ]);
    expect(entries[1]?.changeIds).toEqual([moved.id, field.id]);
  });

  it('splits only when one side alone changes: an annotation of an unchanged marking is its own entry', () => {
    const a1 = change('annotation', 'create', 'A1', { markingId: 'M1', imageId: 'I1' });
    const a2 = change('annotation', 'update', 'A2', {
      markingId: 'M1',
      imageId: 'I1',
      field: 'name',
    });
    const entries = reviewEntries({ changes: [a1, a2] });
    expect(entries.map((e) => [e.key, e.kind])).toEqual([
      ['annotation:A1', 'new'],
      ['annotation:A2', 'changed'],
    ]);
    expect(entries.every((e) => e.markingId === 'M1')).toBe(true);
  });

  it('a marking alone (only moved) is one entry', () => {
    const moved = change('marking', 'update', 'M1', {
      markingId: 'M1',
      imageId: 'I1',
      field: 'rect',
    });
    expect(reviewEntries({ changes: [moved] })).toHaveLength(1);
  });

  it('every other entity is one entry per id', () => {
    const l1 = change('layer', 'update', 'L1', { field: 'name' });
    const l2 = change('layer', 'update', 'L1', { field: 'color' });
    const tag = change('tag', 'create', 'T1');
    const free = change('annotation', 'remove', 'A9');
    const entries = reviewEntries({ changes: [l1, tag, l2, free] });
    expect(entries.map((e) => [e.key, e.kind, e.changeIds.length])).toEqual([
      ['layer:L1', 'changed', 2],
      ['tag:T1', 'new', 1],
      ['annotation:A9', 'removed', 1],
    ]);
  });

  it('entryOfChange maps each change to its entry', () => {
    const m = change('marking', 'create', 'M1', { markingId: 'M1', imageId: 'I1' });
    const a = change('annotation', 'create', 'A1', { markingId: 'M1', imageId: 'I1' });
    const l = change('layer', 'create', 'L1');
    const map = entryOfChange({ changes: [m, a, l] });
    expect(map.get(m.id)?.key).toBe('item:M1');
    expect(map.get(a.id)?.key).toBe('item:M1');
    expect(map.get(l.id)?.key).toBe('layer:L1');
  });

  it('is empty without changes', () => {
    expect(reviewEntries({ changes: [] })).toEqual([]);
  });
});

describe('tagSetLabel (D22)', () => {
  const project = {
    specializations: [
      {
        id: 'notes',
        spec: {
          layers: [
            {
              id: 'L',
              annotationTypes: [
                {
                  id: 'note',
                  fields: [
                    { key: 'body', type: 'string' },
                    { key: 'topics', label: 'Tags', type: 'tagSet', set: 'topics' },
                    { key: 'other', type: 'tagSet', set: 'unlabeled' },
                  ],
                },
              ],
            },
          ],
        },
      },
    ],
  } as unknown as Project;

  it('names the set by the label of its field', () => {
    expect(tagSetLabel(project, 'topics')).toBe('Tags');
  });

  it('falls back to the field key, then to the set id', () => {
    expect(tagSetLabel(project, 'unlabeled')).toBe('other');
    expect(tagSetLabel(project, 'nowhere')).toBe('nowhere');
  });
});
