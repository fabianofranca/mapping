import { describe, expect, it } from 'vitest';
import {
  BatchRuleError,
  ModelError,
  addContainer,
  applySpecialization,
  parseSpec,
  createBatchAnnotation,
  createBatchArrow,
  projectIndex,
  tableRows,
  updateBatchAnnotation,
  type AnnotationResolver,
  type JsonValue,
  type Project,
  type RowAliasTarget,
} from '../../src/model';
import { FORMAT_SPEC_ID, formatProject } from './formatFixtures';
import { nestedProject, nestedWorld } from './nestedFixtures';
import { objectProject } from './objectFixtures';
import { checkBatchTree, createBatchTree } from '../../src/model/batchTree';
import { harness } from '../support/treeHarness';
import { emptyProject } from './fixtures';
import { SPEC_JSON, testCatalog } from './componentFixtures';

// The annotation and arrow rules of the MCP batch (`create_annotation`, `update_annotation`,
// `create_arrow`) live in `src/model/batchAnnotations.ts`: pure functions over the project and a resolver
// the caller provides. A broken rule throws a `BatchRuleError` (or a `ModelError`) with the batch's code
// and message. The fixture is the format project: markings M1–M5, typed annotations A1, A3 (a `table` with
// `ref` columns and a `ref` field), A4, A5 (on the arrow R1), a free one F1 on M5.

const CLASS = `${FORMAT_SPEC_ID}/class`;

/** A resolver over ids and a dictionary of row aliases; every lookup fails the way the batch's would. */
function resolver(
  rowAliases: Record<string, RowAliasTarget> = {},
  taken: readonly string[] = [],
): AnnotationResolver {
  return {
    marking: (ref) => ref,
    annotation: (ref, p) => {
      if (!projectIndex(p).annotations.has(ref)) {
        throw new BatchRuleError('not-found', `annotation not found: ${ref}`);
      }
      return ref;
    },
    layer: (ref, p) => {
      const layer = projectIndex(p).layers.get(ref);
      if (!layer) throw new BatchRuleError('not-found', `layer not found: ${ref}`);
      return layer;
    },
    type: (ref) => {
      const [specId, typeId] = ref.split('/');
      return { specId: specId!, typeId: typeId! };
    },
    rowAlias: (name) => {
      const target = rowAliases[name];
      if (!target) {
        throw new BatchRuleError('unknown-alias', `unknown alias: ${name}`);
      }
      return target;
    },
    aliasTaken: (name) => taken.includes(name),
    markingLabel: (_p, id) => id,
  };
}

function thrown(run: () => unknown): BatchRuleError | ModelError {
  try {
    run();
  } catch (error) {
    if (error instanceof BatchRuleError || error instanceof ModelError) return error;
    throw error;
  }
  throw new Error('expected the rule to throw');
}

function annotationOf(p: Project, id: string) {
  const a = projectIndex(p).annotations.get(id);
  if (!a) throw new Error(`no annotation ${id}`);
  return a;
}

describe('createBatchAnnotation', () => {
  it('adds a typed annotation on a marking, in the type’s layer, with values', () => {
    const p = formatProject();
    const made = createBatchAnnotation(resolver(), p, {
      marking: 'M2',
      type: CLASS,
      name: 'Order',
      values: { name: 'Order', version: 3 },
    });
    const a = annotationOf(made.project, made.annotationId);
    expect(a.markingId).toBe('M2');
    expect(a.name).toBe('Order');
    expect(a.type).toEqual({ specId: FORMAT_SPEC_ID, typeId: 'class' });
    expect(a.values?.name).toBe('Order');
    expect(a.values?.version).toBe(3);
    expect(projectIndex(made.project).layers.get(a.layerId)?.name).toBe('Classes');
    expect(made.ownerId).toBeNull();
    expect(projectIndex(p).annotations.has(made.annotationId)).toBe(false);
  });

  it('adds a typed annotation on an arrow', () => {
    const made = createBatchAnnotation(resolver(), formatProject(), {
      marking: 'R1',
      type: `${FORMAT_SPEC_ID}/flow`,
      values: { note: 'async' },
    });
    const a = annotationOf(made.project, made.annotationId);
    expect(a.markingId).toBe('R1');
    expect(a.values?.note).toBe('async');
  });

  it('adds a free-form annotation with pairs and an owner of the same marking', () => {
    const made = createBatchAnnotation(resolver(), formatProject(), {
      marking: 'M5',
      layer: 'L1',
      name: 'Remark',
      entries: [{ key: 'color', value: 'red' }],
      owner: 'N1',
    });
    const a = annotationOf(made.project, made.annotationId);
    expect(a.type).toBeNull();
    expect(a.entries.map((e) => [e.key, e.value])).toEqual([['color', 'red']]);
    expect(a.parentAnnotationId).toBe('N1');
    expect(made.ownerId).toBe('N1');
  });

  it('sets the rows of a table and defines the alias of each row (`_as`)', () => {
    const made = createBatchAnnotation(resolver(), formatProject(), {
      marking: 'M2',
      type: CLASS,
      values: {
        attributes: [
          { _as: '$first', name: 'id', type: 'String' },
          { _as: '$second', name: 'total', type: 'Number' },
        ],
      },
    });
    const rows = tableRows(
      annotationOf(made.project, made.annotationId).values?.attributes,
    );
    expect(rows.map((r) => r.name)).toEqual(['id', 'total']);
    expect(made.rowAliases.map(([name]) => name)).toEqual(['$first', '$second']);
    expect(made.rowAliases[0]![1]).toEqual({
      kind: 'row',
      annotationId: made.annotationId,
      key: 'attributes',
      rowId: rows[0]!._id,
    });
  });

  it('turns the `ref` field and the `ref` cells into the model’s references', () => {
    const made = createBatchAnnotation(resolver(), formatProject(), {
      marking: 'M2',
      type: CLASS,
      values: {
        attributes: [{ name: 'copy', type: 'String', of: { annotation: 'A3' } }],
        parent: { annotation: 'A4' },
      },
    });
    const a = annotationOf(made.project, made.annotationId);
    expect(a.values?.parent).toEqual({ annotationId: 'A4' });
    expect(tableRows(a.values?.attributes)[0]!.of).toEqual({ annotationId: 'A3' });
  });

  it('refuses a free-form annotation without a layer (`layer-required`)', () => {
    const error = thrown(() =>
      createBatchAnnotation(resolver(), formatProject(), { marking: 'M2' }),
    );
    expect(error).toBeInstanceOf(BatchRuleError);
    expect(error.code).toBe('layer-required');
    expect(error.message).toBe(
      'free-form annotation: provide `layer` (or `type` for a typed annotation)',
    );
  });

  it('refuses `entries` on a typed annotation and `values` on a free-form one', () => {
    expect(
      thrown(() =>
        createBatchAnnotation(resolver(), formatProject(), {
          marking: 'M2',
          type: CLASS,
          entries: [{ key: 'a', value: 'b' }],
        }),
      ).code,
    ).toBe('typed-annotation');
    expect(
      thrown(() =>
        createBatchAnnotation(resolver(), formatProject(), {
          marking: 'M2',
          layer: 'L1',
          values: { name: 'x' },
        }),
      ).code,
    ).toBe('not-typed');
  });

  it('refuses a malformed `ref` value (`invalid-ref-value`) and an unknown pair (`not-found`)', () => {
    const bad = thrown(() =>
      createBatchAnnotation(resolver(), formatProject(), {
        marking: 'M2',
        type: CLASS,
        values: { parent: { key: 'name' } as unknown as JsonValue },
      }),
    );
    expect(bad.code).toBe('invalid-ref-value');
    expect(bad.message).toBe('field parent: "annotation" is missing');
    const missing = thrown(() =>
      createBatchAnnotation(resolver(), formatProject(), {
        marking: 'M2',
        type: CLASS,
        values: { parent: { annotation: 'F1', entry: 'nothing' } },
      }),
    );
    expect(missing.code).toBe('not-found');
    expect(missing.message).toBe('field parent: the annotation has no pair "nothing"');
  });

  it('refuses a row alias that is taken or written wrong', () => {
    const taken = thrown(() =>
      createBatchAnnotation(resolver({}, ['$row']), formatProject(), {
        marking: 'M2',
        type: CLASS,
        values: { attributes: [{ _as: '$row', name: 'x' }] },
      }),
    );
    expect(taken.code).toBe('duplicate-alias');
    expect(taken.message).toBe('alias repeated in the batch: $row');
    const twice = thrown(() =>
      createBatchAnnotation(resolver(), formatProject(), {
        marking: 'M2',
        type: CLASS,
        values: {
          attributes: [
            { _as: '$row', name: 'x' },
            { _as: '$row', name: 'y' },
          ],
        },
      }),
    );
    expect(twice.code).toBe('duplicate-alias');
    const malformed = thrown(() =>
      createBatchAnnotation(resolver(), formatProject(), {
        marking: 'M2',
        type: CLASS,
        values: { attributes: [{ _as: 'row', name: 'x' }] },
      }),
    );
    expect(malformed.code).toBe('invalid-alias');
    expect(malformed.message).toBe('field attributes: "_as" is an alias like "$row"');
  });

  it('refuses a table that is not a list of objects (`invalid-value`)', () => {
    const notList = thrown(() =>
      createBatchAnnotation(resolver(), formatProject(), {
        marking: 'M2',
        type: CLASS,
        values: { attributes: 'x' },
      }),
    );
    expect(notList.code).toBe('invalid-value');
    expect(notList.message).toBe('field attributes: a table is a list of rows');
    const notRow = thrown(() =>
      createBatchAnnotation(resolver(), formatProject(), {
        marking: 'M2',
        type: CLASS,
        values: { attributes: ['x'] },
      }),
    );
    expect(notRow.message).toBe('field attributes: row 0 is not an object');
  });
});

describe('updateBatchAnnotation', () => {
  it('changes a value and reports it', () => {
    const made = updateBatchAnnotation(resolver(), formatProject(), {
      annotation: 'A3',
      values: { name: 'Customer' },
    });
    expect(annotationOf(made.project, 'A3').values?.name).toBe('Customer');
    expect(made.changes).toEqual(['fields name']);
  });

  it('replaces the rows of a table, keeping a row by its `_id` and aliasing a new one', () => {
    const made = updateBatchAnnotation(resolver(), formatProject(), {
      annotation: 'A3',
      values: {
        attributes: [
          { _id: 'R2', name: 'id', type: 'UUID' },
          { _as: '$added', name: 'created', type: 'Date' },
        ],
      },
    });
    const rows = tableRows(annotationOf(made.project, 'A3').values?.attributes);
    expect(rows.map((r) => [r._id, r.name])).toEqual([
      ['R2', 'id'],
      [rows[1]!._id, 'created'],
    ]);
    expect(rows[1]!._id).not.toBe('R1');
    expect(made.rowAliases.map(([name]) => name)).toEqual(['$added']);
  });

  it('refuses a row `_id` the table does not have', () => {
    const error = thrown(() =>
      updateBatchAnnotation(resolver(), formatProject(), {
        annotation: 'A3',
        values: { attributes: [{ _id: 'R9', name: 'x' }] },
      }),
    );
    expect(error.code).toBe('not-found');
    expect(error.message).toBe('field attributes: row R9 does not exist');
  });

  it('refuses a row alias that belongs to another table in a `ref` value', () => {
    const alias: RowAliasTarget = {
      kind: 'row',
      annotationId: 'A1',
      key: 'attributes',
      rowId: 'R1',
    };
    const error = thrown(() =>
      updateBatchAnnotation(resolver({ $r: alias }), formatProject(), {
        annotation: 'A3',
        values: { parent: { annotation: 'A3', key: 'attributes', row: '$r' } },
      }),
    );
    expect(error.code).toBe('invalid-ref-value');
    expect(error.message).toBe('field parent: row $r belongs to another table');
  });

  it('changes the owner and removes it with `null`', () => {
    const moved = updateBatchAnnotation(resolver(), formatProject(), {
      annotation: 'F1',
      owner: 'N1',
    });
    expect(annotationOf(moved.project, 'F1').parentAnnotationId).toBe('N1');
    expect(moved.changes[0]).toMatch(/^owner /);
    const freed = updateBatchAnnotation(resolver(), moved.project, {
      annotation: 'F1',
      owner: null,
    });
    expect(annotationOf(freed.project, 'F1').parentAnnotationId).toBeNull();
    expect(freed.changes).toEqual(['no owner']);
  });

  it('changes the name and the pairs of a free-form annotation', () => {
    const made = updateBatchAnnotation(resolver(), formatProject(), {
      annotation: 'F2',
      name: 'Renamed',
      entries: [{ key: 'k', value: 'v' }],
    });
    const a = annotationOf(made.project, 'F2');
    expect(a.name).toBe('Renamed');
    expect(a.entries.map((e) => e.key)).toEqual(['k']);
    expect(made.changes).toEqual(['name "Renamed"', '1 pair(s)']);
  });

  it('refuses an unknown annotation with the resolver’s error', () => {
    const error = thrown(() =>
      updateBatchAnnotation(resolver(), formatProject(), { annotation: 'A99' }),
    );
    expect(error.code).toBe('not-found');
    expect(error.message).toBe('annotation not found: A99');
  });
});

describe('createBatchArrow', () => {
  it('creates an arrow between two markings, with a style and a name', () => {
    const made = createBatchArrow(resolver(), formatProject(), {
      from: 'M2',
      to: 'M4',
      name: 'calls',
    });
    expect(made.from).toBe('M2');
    expect(made.to).toBe('M4');
    const arrow = projectIndex(made.project).arrows.get(made.id);
    expect(arrow?.name).toBe('calls');
    expect(arrow?.from).toBe('M2');
    expect(arrow?.to).toBe('M4');
  });

  it('refuses `points`: the route belongs to the person', () => {
    const error = thrown(() =>
      createBatchArrow(resolver(), formatProject(), {
        from: 'M2',
        to: 'M4',
        points: [[0, 0]],
      }),
    );
    expect(error.code).toBe('invalid-arguments');
    expect(error.message).toBe(
      "`points` is not accepted: the arrow's route belongs to the person (the server only provides the endpoints and the style)",
    );
  });
});

describe('a `ref` value that is not a pair, field or row', () => {
  it('refuses a `key` that is not a string instead of citing the whole annotation', () => {
    const error = thrown(() =>
      updateBatchAnnotation(resolver(), formatProject(), {
        annotation: 'A3',
        values: { parent: { annotation: 'A4', key: null } },
      }),
    );
    expect(error.code).toBe('invalid-ref-value');
  });

  it('cites the whole annotation when only `annotation` is given', () => {
    const made = updateBatchAnnotation(resolver(), formatProject(), {
      annotation: 'A3',
      values: { parent: { annotation: 'A4' } },
    });
    expect(annotationOf(made.project, 'A3').values?.parent).toEqual({
      annotationId: 'A4',
    });
  });
});

// Nested rows (stage #4119, NT4, decision 18): a nested cell is a list of rows with the top-level rules at every level.
describe('nested rows in `values`', () => {
  const rowsOf = (p: Project, key = 'variations') =>
    tableRows(projectIndex(p).annotations.get('P')!.values?.[key]);

  it('creates nested rows with fresh `_id`s at every level, in order', () => {
    const made = updateBatchAnnotation(resolver(), nestedProject(), {
      annotation: 'P',
      values: {
        variations: [
          {
            section: 'Color:',
            options: [
              {
                value: 'Black',
                state: 'selected',
                extras: [{ note: 'n1', _as: '$deep' }],
              },
              { value: 'White', _as: '$white' },
            ],
          },
        ],
      },
    });
    const [variation] = rowsOf(made.project);
    const options = tableRows(variation!.options);
    expect(options.map((o) => o.value)).toEqual(['Black', 'White']);
    expect(options[0]!.state).toBe('selected');
    expect(tableRows(options[0]!.extras).map((x) => x.note)).toEqual(['n1']);
    const ids = [
      variation!._id,
      ...options.map((o) => o._id),
      tableRows(options[0]!.extras)[0]!._id,
    ];
    expect(new Set(ids).size).toBe(4);
    expect(made.rowAliases.map(([name]) => name)).toEqual(['$deep', '$white']);
    expect(made.rowAliases[0]![1]).toMatchObject({
      annotationId: 'P',
      key: 'variations',
      rowId: tableRows(options[0]!.extras)[0]!._id,
    });
  });

  it('keeps a nested row by its `_id` and removes the nested rows left out', () => {
    const made = updateBatchAnnotation(resolver(), nestedWorld(), {
      annotation: 'P',
      values: {
        variations: [
          { _id: 'V1', options: [{ _id: 'O1', value: 'Jet' }, { value: 'Red' }] },
        ],
      },
    });
    const [v1] = rowsOf(made.project);
    expect(v1!._id).toBe('V1');
    const options = tableRows(v1!.options);
    expect(options.map((o) => o.value)).toEqual(['Jet', 'Red']);
    expect(options[0]!._id).toBe('O1');
    expect(options[1]!._id).not.toBe('O2');
    // `V2` was left out; the sub-rows `X1` of `O1` stay because `extras` was not given
    expect(rowsOf(made.project).map((r) => r._id)).toEqual(['V1']);
    expect(tableRows(options[0]!.extras).map((x) => x._id)).toEqual(['X1']);
  });

  it('refuses a nested `_id` that is not in the field tree, or that repeats, at the cell path', () => {
    const unknown = thrown(() =>
      updateBatchAnnotation(resolver(), nestedWorld(), {
        annotation: 'P',
        values: { variations: [{ _id: 'V1', options: [{ _id: 'ZZ', value: 'x' }] }] },
      }),
    );
    expect(unknown.code).toBe('invalid-value');
    expect(unknown.message).toBe('field variations[0].options[0]: row ZZ does not exist');
    const repeated = thrown(() =>
      updateBatchAnnotation(resolver(), nestedWorld(), {
        annotation: 'P',
        values: {
          variations: [{ _id: 'V1', options: [{ _id: 'O1' }, { _id: 'O1' }] }],
        },
      }),
    );
    expect(repeated.code).toBe('invalid-value');
    expect(repeated.message).toBe('field variations[0].options[1]: row O1 is repeated');
    // a row of another table of the tree is not a row of this one
    const other = thrown(() =>
      updateBatchAnnotation(resolver(), nestedWorld(), {
        annotation: 'P',
        values: { variations: [{ _id: 'V1', options: [{ _id: 'O3' }] }] },
      }),
    );
    expect(other.code).toBe('invalid-value');
  });

  it('refuses a nested cell that is not a list of objects', () => {
    const error = thrown(() =>
      updateBatchAnnotation(resolver(), nestedWorld(), {
        annotation: 'P',
        values: { variations: [{ _id: 'V1', options: 'x' }] },
      }),
    );
    expect(error.code).toBe('invalid-value');
    expect(error.message).toBe('field variations[0].options: a table is a list of rows');
  });

  it('takes a `ref` cell at a nested level, by an alias of a deeper row', () => {
    const alias: RowAliasTarget = {
      kind: 'row',
      annotationId: 'P',
      key: 'variations',
      rowId: 'O2',
    };
    const made = updateBatchAnnotation(resolver({ $o2: alias }), nestedWorld(), {
      annotation: 'C',
      values: {
        picks: [
          { inner: [{ target: { annotation: 'P', key: 'variations', row: '$o2' } }] },
        ],
      },
    });
    const picks = tableRows(
      projectIndex(made.project).annotations.get('C')!.values?.picks,
    );
    const inner = tableRows(picks[0]!.inner);
    expect(inner[0]!.target).toEqual({
      annotationId: 'P',
      key: 'variations',
      rowId: 'O2',
    });
  });

  it('a `ref` `row` is an id at any level and an index only at the top level', () => {
    const byId = updateBatchAnnotation(resolver(), nestedWorld(), {
      annotation: 'C',
      values: { pick: { annotation: 'P', key: 'variations', row: 'O2' } },
    });
    expect(projectIndex(byId.project).annotations.get('C')!.values?.pick).toEqual({
      annotationId: 'P',
      key: 'variations',
      rowId: 'O2',
    });
    // index 1 is the second TOP-LEVEL row (`V2`), which the `option` tag does not accept; index 2 does not exist
    const top = thrown(() =>
      updateBatchAnnotation(resolver(), nestedWorld(), {
        annotation: 'C',
        values: { pick: { annotation: 'P', key: 'variations', row: 1 } },
      }),
    );
    expect(top.code).toBe('ref-not-accepted');
    const beyond = thrown(() =>
      updateBatchAnnotation(resolver(), nestedWorld(), {
        annotation: 'C',
        values: { pick: { annotation: 'P', key: 'variations', row: 2 } },
      }),
    );
    expect(beyond.code).toBe('not-found');
  });
});

describe('object values (stage #4557, OB3)', () => {
  const AVATAR = 'objects/avatar';
  const valuesOf = (p: Project, id: string) => annotationOf(p, id).values!;
  const update = (p: Project, annotation: string, values: Record<string, JsonValue>) =>
    updateBatchAnnotation(resolver(), p, { annotation, values });
  const rowsOf = (p: Project, id: string, key: string) => tableRows(valuesOf(p, id)[key]);

  it('create fills the absent subfields with their defaults and keeps the ones written', () => {
    const made = createBatchAnnotation(resolver(), objectProject(), {
      marking: 'M1',
      type: AVATAR,
      values: { variant: { url: 'https://x/y.png' } },
    });
    expect(valuesOf(made.project, made.annotationId).variant).toMatchObject({
      kind: 'initial',
      size: 12,
      url: 'https://x/y.png',
    });
  });

  it('an update with a partial object keeps the other subfields (merge by key)', () => {
    let p = update(objectProject(), 'A', {
      variant: { kind: 'photo', label: 'Ana', size: 20 },
    }).project;
    p = update(p, 'A', { variant: { url: 'u' } }).project;
    expect(valuesOf(p, 'A').variant).toMatchObject({
      kind: 'photo',
      label: 'Ana',
      size: 20,
      url: 'u',
    });
  });

  it('null clears one subfield and keeps the rest; null on the object clears it all', () => {
    let p = update(objectProject(), 'A', { variant: { label: 'Ana', url: 'u' } }).project;
    p = update(p, 'A', { variant: { url: null } }).project;
    expect(valuesOf(p, 'A').variant).toMatchObject({ label: 'Ana', url: null });
    p = update(p, 'A', { variant: null }).project;
    expect(valuesOf(p, 'A').variant).toBeNull();
  });

  it('merges by key at every level', () => {
    let p = update(objectProject(), 'A', { meta: { deep: { note: 'n' } } }).project;
    p = update(p, 'A', { meta: { deep: { count: 2 } } }).project;
    expect(valuesOf(p, 'A').meta).toMatchObject({ deep: { note: 'n', count: 2 } });
  });

  it('refuses a non-object value and an unknown subfield at the dotted path', () => {
    const notObject = thrown(() => update(objectProject(), 'A', { variant: 'x' }));
    expect([notObject.code, (notObject as ModelError).message]).toEqual([
      'invalid-value',
      expect.stringContaining('variant'),
    ]);
    const unknown = thrown(() =>
      update(objectProject(), 'A', { meta: { deep: { bogus: 1 } } }),
    );
    expect(unknown.code).toBe('unknown-field');
    expect(unknown.message).toContain('meta.deep.bogus');
  });

  it('checks every subfield like a field of its type, at its path', () => {
    const option = thrown(() =>
      update(objectProject(), 'A', { variant: { kind: 'bogus' } }),
    );
    expect(option.code).toBe('unknown-option');
    expect(option.message).toContain('variant.kind');
    const number = thrown(() =>
      update(objectProject(), 'A', { variant: { size: 'big' } }),
    );
    expect(number.code).toBe('invalid-value');
    expect(number.message).toContain('variant.size');
  });

  it('a `ref` to a tagged subfield takes the dotted key, in a field and in a subfield', () => {
    const made = update(objectProject(), 'A', {
      link: { annotation: 'A2', key: 'form.fieldName' },
      meta: { owner: { annotation: 'A2', key: 'form.fieldName' } },
    });
    const ref = { annotationId: 'A2', key: 'form.fieldName' };
    expect(valuesOf(made.project, 'A').link).toEqual(ref);
    expect(valuesOf(made.project, 'A').meta).toMatchObject({ owner: ref });
    const untagged = thrown(() =>
      update(objectProject(), 'A', { link: { annotation: 'A2', key: 'variant.label' } }),
    );
    expect(untagged.code).toBe('ref-not-accepted');
    const missing = thrown(() =>
      update(objectProject(), 'A', { link: { annotation: 'A2', key: 'form.nope' } }),
    );
    expect(missing.code).toBe('ref-not-accepted');
  });

  it('a table inside an object follows the row rules: `_as`, `_id` keeps, the rest goes', () => {
    const first = update(objectProject(), 'A', {
      filters: { mode: 'some', chips: [{ label: 'a', _as: '$a' }, { label: 'b' }] },
    });
    const chips = tableRows(
      (valuesOf(first.project, 'A').filters as Record<string, JsonValue>).chips,
    );
    expect(chips.map((c) => c.label)).toEqual(['a', 'b']);
    expect(first.rowAliases).toEqual([
      ['$a', { kind: 'row', annotationId: 'A', key: 'filters', rowId: chips[0]!._id }],
    ]);
    const second = update(first.project, 'A', {
      filters: { chips: [{ _id: chips[1]!._id, color: 'red' }] },
    });
    const filters = valuesOf(second.project, 'A').filters as Record<string, JsonValue>;
    expect(filters.mode).toBe('some');
    expect(tableRows(filters.chips)).toEqual([
      { _id: chips[1]!._id, label: 'b', color: 'red' },
    ]);
    const bad = thrown(() =>
      update(second.project, 'A', { filters: { chips: [{ _id: 'zzz' }] } }),
    );
    expect(bad.code).toBe('not-found');
  });

  it('an object cell of a row merges by key, with its sub-table inside', () => {
    const first = update(objectProject(), 'L', {
      items: [
        {
          name: 'x',
          price: { amount: 3, tiers: [{ name: 't1', from: 1, _as: '$t' }] },
        },
      ],
    });
    const [row] = rowsOf(first.project, 'L', 'items');
    expect(row!.price).toMatchObject({ amount: 3, currency: 'usd' });
    const price = row!.price as Record<string, JsonValue>;
    const tiers = tableRows(price.tiers);
    expect(tiers.map((t) => t.name)).toEqual(['t1']);
    expect(first.rowAliases[0]).toEqual([
      '$t',
      { kind: 'row', annotationId: 'L', key: 'items', rowId: tiers[0]!._id },
    ]);
    const second = update(first.project, 'L', {
      items: [{ _id: row!._id, price: { currency: 'eur' } }],
    });
    const [kept] = rowsOf(second.project, 'L', 'items');
    expect(kept!.price).toMatchObject({ amount: 3, currency: 'eur' });
    expect(tableRows((kept!.price as Record<string, JsonValue>).tiers)).toHaveLength(1);
    const unknown = thrown(() =>
      update(second.project, 'L', {
        items: [{ _id: row!._id, price: { bogus: 1 } }],
      }),
    );
    expect(unknown.code).toBe('unknown-field');
    expect(unknown.message).toContain('price.bogus');
  });
});

describe('object values in an intent tree node (stage #4557, OB3)', () => {
  /** The `test` library, with an `object` field `meta` added to its `text` type (specialization `formatVersion` 35). */
  function treeProject() {
    const raw = JSON.parse(JSON.stringify(SPEC_JSON)) as typeof SPEC_JSON;
    raw.formatVersion = 35;
    const text = raw.layers[0]!.annotationTypes.find((t) => t.id === 'text')!;
    text.fields.push({
      key: 'meta',
      type: 'object',
      fields: [
        { key: 'kind', type: 'enum', options: ['a', 'b'] },
        { key: 'size', type: 'number' },
        { key: 'deep', type: 'object', fields: [{ key: 'count', type: 'number' }] },
        { key: 'link', type: 'ref', accepts: { free: true } },
      ],
    } as never);
    const parsed = parseSpec(raw);
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const base = addContainer(
      applySpecialization(emptyProject(), parsed.spec, {
        newId: (() => {
          let n = 0;
          return () => `LS${++n}`;
        })(),
        packageSpecName: 'test.spec.json',
      }),
      { id: 'I1', file: 'images/screen.png', width: 1000, height: 800 },
    );
    return { base, h: harness(testCatalog(), base) };
  }
  const problemsOf = (values: Record<string, JsonValue>) => {
    const { base, h } = treeProject();
    const found = checkBatchTree(h.ctx, base, {
      container: 'I1',
      tree: { type: 'test/text', values: { meta: values } },
    });
    return found.problems.map((p) => [p.code, p.message]);
  };

  it('accepts a nested object and checks its subfields like fields of their type', () => {
    expect(problemsOf({ kind: 'a', size: 3, deep: { count: 1 }, link: null })).toEqual(
      [],
    );
    expect(problemsOf({ kind: 'z' })).toEqual([
      ['unknown-option', expect.stringContaining('meta.kind')],
    ]);
    expect(problemsOf({ deep: { count: 'x' } })).toEqual([
      ['invalid-value', expect.stringContaining('meta.deep.count')],
    ]);
    expect(problemsOf({ bogus: 1 })).toEqual([
      ['unknown-field', expect.stringContaining('meta.bogus')],
    ]);
  });

  it('refuses a value that is not an object', () => {
    const { base, h } = treeProject();
    const found = checkBatchTree(h.ctx, base, {
      container: 'I1',
      tree: { type: 'test/text', values: { meta: 'x' } },
    });
    expect(found.problems.map((p) => p.code)).toEqual(['invalid-value']);
  });

  it('creates the node with the object merged over its defaults', () => {
    const { base, h } = treeProject();
    const outcome = createBatchTree(h.ctx, base, {
      container: 'I1',
      tree: { type: 'test/text', values: { meta: { size: 4 } } },
    });
    if (!outcome.ok) throw new Error(JSON.stringify(outcome.problems));
    const created = outcome.created[0]!.annotationId!;
    expect(
      projectIndex(outcome.project).annotations.get(created)!.values?.meta,
    ).toMatchObject({
      size: 4,
      kind: null,
    });
  });
});
