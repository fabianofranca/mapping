import { describe, expect, it } from 'vitest';
import {
  applyAccepted,
  computeChanges,
  getAnnotationIssues,
  patchProject,
  updateSpecialization,
  type Annotation,
  type Project,
  type Proposal,
  type Spec,
  type SpecMigrationStep,
  type SpecAnnotationType,
  type TypedValues,
} from '../../src/model';
import {
  annotationOf,
  badgeType,
  buttonType,
  chipType,
  libProject,
  libSpec,
  row,
  setRaw,
  valuesOf,
} from './libraryMigrationFixtures';
import { AT, changeOf, decided, propose } from './proposalFixtures';
import { emptyProject } from './fixtures';

// Stage #3160 (ME1): applying a library update by proposal (`computeChanges` → `patchProject`)
// gives the project the model's `updateSpecialization` gives, including the annotations whose
// removed or renamed field was empty (`null`): the proposal carries no change for them
// (`values.<key>` absent is `null`), so the applier has to drop the key.

const FIELD = 'size';

function withoutField(type: SpecAnnotationType, key: string): SpecAnnotationType {
  return { ...type, fields: type.fields.filter((f) => f.key !== key) };
}

function renamedField(type: SpecAnnotationType, from: string, to: string) {
  return {
    ...type,
    fields: type.fields.map((f) => (f.key === from ? { ...f, key: to } : f)),
  };
}

function next(
  steps: SpecMigrationStep[],
  layers?: { c: SpecAnnotationType[]; e?: SpecAnnotationType[] },
): Spec {
  return libSpec(2, layers, { migrations: [{ from: 1, to: 2, steps }] });
}

const REMOVE_SIZE: SpecMigrationStep = {
  op: 'remove-field',
  type: 'button',
  field: FIELD,
};

function removeSizeSpec(): Spec {
  return next([REMOVE_SIZE], {
    c: [withoutField(buttonType(), FIELD), badgeType()],
    e: [chipType()],
  });
}

/** The proposal applied as a whole: what the app's "Apply accepted" does with the changes. */
function applied(p: Project, v2: Spec) {
  const model = updateSpecialization(p, v2);
  const result = patchProject(p, computeChanges(p, model));
  expect(result.problems).toEqual([]);
  return { model, applied: result.project };
}

/**
 * The values without the empty ones: the proposal reads an absent `values.<key>` as `null`, so the
 * model's `title: null` (the new key of a rename) and an absent `title` are the same value. A key
 * the new type no longer has is still caught by the pending items compared below (`unknown-field`).
 */
function filled(values: TypedValues | null): TypedValues | null {
  if (values === null) return null;
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null));
}

function annotationsEqual(model: Project, got: Project): void {
  expect(got.annotations.map((a) => a.id)).toEqual(model.annotations.map((a) => a.id));
  for (const want of model.annotations) {
    const has = annotationOf(got, want.id);
    expect(
      {
        type: has.type,
        values: filled(has.values),
        role: has.parentRole,
        owner: has.parentAnnotationId,
      },
      `annotation ${want.id}`,
    ).toEqual({
      type: want.type,
      values: filled(want.values),
      role: want.parentRole,
      owner: want.parentAnnotationId,
    });
    expect(getAnnotationIssues(got, want.id), `issues of ${want.id}`).toEqual(
      getAnnotationIssues(model, want.id),
    );
  }
}

describe('remove-field of an empty field (a)', () => {
  function before(): Project {
    return libProject(libSpec(1), [
      { id: 'B1', type: 'button' },
      { id: 'B2', type: 'button', values: { size: 3 } },
    ]);
  }

  it('an empty value and a value with content both leave `values`, as in the model', () => {
    const { model, applied: got } = applied(before(), removeSizeSpec());
    expect(valuesOf(model, 'B1')).not.toHaveProperty(FIELD);
    expect(valuesOf(got, 'B1')).toEqual(valuesOf(model, 'B1'));
    expect(valuesOf(got, 'B2')).toEqual(valuesOf(model, 'B2'));
    expect(valuesOf(got, 'B2')).not.toHaveProperty(FIELD);
    annotationsEqual(model, got);
  });
});

describe('rename-field of an empty field (b)', () => {
  it('the `from` key leaves with `null` and with a value; neither keeps it', () => {
    const p = libProject(libSpec(1), [
      { id: 'B1', type: 'button' },
      { id: 'B2', type: 'button', values: { label: 'OK' } },
    ]);
    const v2 = next(
      [{ op: 'rename-field', type: 'button', from: 'label', to: 'title' }],
      {
        c: [{ ...renamedField(buttonType(), 'label', 'title') }, badgeType()],
        e: [chipType()],
      },
    );
    const { model, applied: got } = applied(p, v2);
    expect(valuesOf(got, 'B1')).not.toHaveProperty('label');
    expect(valuesOf(got, 'B2')).not.toHaveProperty('label');
    expect(valuesOf(got, 'B2').title).toBe('OK');
    annotationsEqual(model, got);
  });
});

// ---------------------------------------------------------------------------
// (c) Round trip of every step kind, over `null`, a value and no key.

const ROLES = [
  { id: 'click', name: 'Click' },
  { id: 'tap', name: 'Tap' },
  { id: 'hover', name: 'Focus' },
];

function roleButton(): SpecAnnotationType {
  return buttonType({ allowedChildren: ['chip', 'badge'], childRoles: ROLES });
}

/** Button, chip and badge annotations with `null`, with values and with no key at all. */
function mixedProject(): Project {
  const spec = libSpec(1, { c: [roleButton(), badgeType()], e: [chipType()] });
  let p = libProject(spec, [
    { id: 'B1', type: 'button' },
    {
      id: 'B2',
      type: 'button',
      values: {
        label: 'OK',
        style: 'primary',
        size: 3,
        rows: [row('r1', { col: 'x', kind: 'a', extra: 'e' })],
      },
    },
    { id: 'B3', type: 'button' },
    { id: 'C1', type: 'chip', parent: 'B1', role: 'click' },
    { id: 'C2', type: 'chip', parent: 'B2', role: 'hover', values: { a: 'x', b: 'y' } },
    { id: 'C3', type: 'chip', parent: 'B3' },
    { id: 'G1', type: 'badge' },
    { id: 'G2', type: 'badge', parent: 'B2', role: 'click', values: { text: 'hi' } },
    { id: 'G3', type: 'badge' },
  ]);
  for (const id of ['B3', 'C3', 'G3']) p = setRaw(p, id, {});
  return p;
}

interface StepCase {
  readonly name: string;
  readonly v2: () => Spec;
}

const STEP_CASES: readonly StepCase[] = [
  {
    name: 'remove-field',
    v2: () =>
      next([REMOVE_SIZE], {
        c: [roleButton2((b) => withoutField(b, FIELD)), badgeType()],
        e: [chipType()],
      }),
  },
  {
    name: 'remove-field (column)',
    v2: () =>
      next([{ op: 'remove-field', type: 'button', field: 'rows.extra' }], {
        c: [
          roleButton2((b) => ({
            ...b,
            fields: b.fields.map((f) =>
              f.type === 'table'
                ? { ...f, columns: f.columns.filter((c) => c.key !== 'extra') }
                : f,
            ),
          })),
          badgeType(),
        ],
        e: [chipType()],
      }),
  },
  {
    name: 'rename-field (top level)',
    v2: () =>
      next([{ op: 'rename-field', type: 'button', from: 'label', to: 'title' }], {
        c: [roleButton2((b) => renamedField(b, 'label', 'title')), badgeType()],
        e: [chipType()],
      }),
  },
  {
    name: 'rename-field (table column)',
    v2: () =>
      next([{ op: 'rename-field', type: 'button', from: 'rows.col', to: 'rows.name' }], {
        c: [
          roleButton2((b) => ({
            ...b,
            fields: b.fields.map((f) =>
              f.type === 'table'
                ? {
                    ...f,
                    columns: f.columns.map((c) =>
                      c.key === 'col' ? { ...c, key: 'name' } : c,
                    ),
                  }
                : f,
            ),
          })),
          badgeType(),
        ],
        e: [chipType()],
      }),
  },
  {
    name: 'map-values',
    v2: () =>
      next(
        [
          {
            op: 'map-values',
            type: 'button',
            field: 'style',
            values: { primary: 'filled' },
          },
        ],
        {
          c: [
            roleButton2((b) => ({
              ...b,
              fields: b.fields.map((f) =>
                f.key === 'style' ? { ...f, options: ['filled', 'text'] } : f,
              ),
            })),
            badgeType(),
          ],
          e: [chipType()],
        },
      ),
  },
  {
    name: 'fill-field',
    v2: () =>
      next([{ op: 'fill-field', type: 'button', field: 'size', default: 1 }], {
        c: [roleButton(), badgeType()],
        e: [chipType()],
      }),
  },
  {
    name: 'copy-field',
    v2: () =>
      next([{ op: 'copy-field', type: 'chip', from: 'a', to: 'b' }], {
        c: [roleButton(), badgeType()],
        e: [chipType()],
      }),
  },
  {
    name: 'add-field',
    v2: () =>
      next([{ op: 'add-field', type: 'button', field: 'tag' }], {
        c: [
          roleButton2((b) => ({
            ...b,
            fields: [...b.fields, { key: 'tag', type: 'string' }],
          })),
          badgeType(),
        ],
        e: [chipType()],
      }),
  },
  {
    name: 'rename-type',
    v2: () =>
      next([{ op: 'rename-type', from: 'button', to: 'cta' }], {
        c: [{ ...roleButton(), id: 'cta' }, badgeType()],
        e: [chipType()],
      }),
  },
  {
    name: 'remove-type (convert)',
    v2: () =>
      next([{ op: 'remove-type', type: 'badge', mode: 'convert' }], {
        c: [roleButton()],
        e: [chipType()],
      }),
  },
  {
    name: 'remove-type (delete)',
    v2: () =>
      next([{ op: 'remove-type', type: 'badge', mode: 'delete' }], {
        c: [roleButton()],
        e: [chipType()],
      }),
  },
  {
    name: 'rename-role',
    v2: () =>
      next([{ op: 'rename-role', type: 'button', from: 'click', to: 'press' }], {
        c: [
          buttonType({
            allowedChildren: ['chip', 'badge'],
            childRoles: [
              { id: 'press', name: 'Click' },
              { id: 'tap', name: 'Tap' },
              { id: 'hover', name: 'Focus' },
            ],
          }),
          badgeType(),
        ],
        e: [chipType()],
      }),
  },
  {
    name: 'remove-role (clear)',
    v2: () =>
      next([{ op: 'remove-role', type: 'button', role: 'click', mode: 'clear' }], {
        c: [
          buttonType({
            allowedChildren: ['chip', 'badge'],
            childRoles: ROLES.filter((r) => r.id !== 'click'),
          }),
          badgeType(),
        ],
        e: [chipType()],
      }),
  },
  {
    name: 'remove-role (unlink)',
    v2: () =>
      next([{ op: 'remove-role', type: 'button', role: 'click', mode: 'unlink' }], {
        c: [
          buttonType({
            allowedChildren: ['chip', 'badge'],
            childRoles: ROLES.filter((r) => r.id !== 'click'),
          }),
          badgeType(),
        ],
        e: [chipType()],
      }),
  },
  {
    name: 'set-role',
    v2: () =>
      next([{ op: 'set-role', type: 'button', role: 'tap', childType: 'chip' }], {
        c: [roleButton(), badgeType()],
        e: [chipType()],
      }),
  },
];

function roleButton2(edit: (b: SpecAnnotationType) => SpecAnnotationType) {
  return edit(roleButton());
}

describe('round trip of every migration step (c)', () => {
  for (const c of STEP_CASES) {
    it(`${c.name}: the applied project has the model's values, type, links and pending items`, () => {
      const p = mixedProject();
      const { model, applied: got } = applied(p, c.v2());
      annotationsEqual(model, got);
    });
  }
});

describe('table columns with an empty cell (code review)', () => {
  it('a removed or renamed column leaves no `null` cell, as in the model', () => {
    const base = libProject(libSpec(1), [
      {
        id: 'B1',
        type: 'button',
        values: { rows: [row('r1', { col: 'x', kind: null, extra: null })] },
      },
    ]);
    const tableOf = (edit: (c: { key: string }) => unknown) =>
      buttonType().fields.map((f) =>
        f.type === 'table' ? { ...f, columns: f.columns.map(edit) } : f,
      );
    const removed = next([{ op: 'remove-field', type: 'button', field: 'rows.extra' }], {
      c: [
        buttonType({
          fields: buttonType().fields.map((f) =>
            f.type === 'table'
              ? { ...f, columns: f.columns.filter((c) => c.key !== 'extra') }
              : f,
          ),
        }),
        badgeType(),
      ],
      e: [chipType()],
    });
    const renamed = next(
      [{ op: 'rename-field', type: 'button', from: 'rows.col', to: 'rows.name' }],
      {
        c: [
          buttonType({
            fields: tableOf((c) =>
              c.key === 'col' ? { ...c, key: 'name' } : c,
            ) as never,
          }),
          badgeType(),
        ],
        e: [chipType()],
      },
    );
    for (const v2 of [removed, renamed]) {
      const { model, applied: got } = applied(base, v2);
      expect(valuesOf(got, 'B1').rows).toEqual(valuesOf(model, 'B1').rows);
      annotationsEqual(model, got);
    }
  });
});

// ---------------------------------------------------------------------------
// (d) Order across two applies

function acceptOnly(p: Proposal, base: Project, ids: readonly string[]): Proposal {
  let out = p;
  for (const id of ids) out = decided(out, base, { level: 'change', id }, 'accepted');
  return out;
}

describe('order across two applies (d)', () => {
  it('the values first, the specialization later: no annotation keeps `size` or an unknown-field', () => {
    const base = libProject(libSpec(1), [
      { id: 'B1', type: 'button' },
      { id: 'B2', type: 'button', values: { size: 3 } },
    ]);
    const after = updateSpecialization(base, removeSizeSpec());
    const proposal = propose(base, after);
    const clear = changeOf(proposal, 'annotation', 'B2', `values.${FIELD}`);
    const spec = changeOf(proposal, 'specialization', 'lib');
    // The empty one has no change: only the annotation with a value carries one.
    expect(proposal.changes.filter((c) => c.field === `values.${FIELD}`)).toEqual([
      clear,
    ]);

    const first = applyAccepted(base, acceptOnly(proposal, base, [clear.id]), AT);
    if (!first.ok) throw new Error(JSON.stringify(first.issues));
    expect(first.applied.map((c) => c.id)).toEqual([clear.id]);
    expect(first.project.specializations[0]?.version).toBe(1);
    expect(valuesOf(first.project, 'B1')).toHaveProperty(FIELD, null);
    expect(valuesOf(first.project, 'B2')).toHaveProperty(FIELD, null);

    const second = applyAccepted(
      first.project,
      acceptOnly(first.proposal, first.project, [spec.id]),
      AT,
    );
    if (!second.ok) throw new Error(JSON.stringify(second.issues));
    expect(second.applied.map((c) => c.id)).toEqual([spec.id]);
    expect(second.project.specializations[0]?.version).toBe(2);
    for (const a of second.project.annotations) {
      expect(a.values, a.id).not.toHaveProperty(FIELD);
      expect(getAnnotationIssues(second.project, a.id).map((i) => i.code)).not.toContain(
        'unknown-field',
      );
    }
  });
});

// ---------------------------------------------------------------------------
// (e) What stays

describe('what the drop leaves alone (e)', () => {
  it('a rejected `values.size` change with a value keeps the value and its unknown-field', () => {
    const base = libProject(libSpec(1), [
      { id: 'B1', type: 'button' },
      { id: 'B2', type: 'button', values: { size: 3 } },
    ]);
    const proposal = propose(base, updateSpecialization(base, removeSizeSpec()));
    const clear = changeOf(proposal, 'annotation', 'B2', `values.${FIELD}`);
    const spec = changeOf(proposal, 'specialization', 'lib');
    const reviewed = decided(
      acceptOnly(proposal, base, [spec.id]),
      base,
      { level: 'change', id: clear.id },
      'rejected',
    );
    const result = applyAccepted(base, reviewed, AT);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(valuesOf(result.project, 'B2')[FIELD]).toBe(3);
    expect(getAnnotationIssues(result.project, 'B2')).toEqual([
      { code: 'unknown-field', key: FIELD },
    ]);
    // The empty one has no change to reject: it leaves with the specialization.
    expect(valuesOf(result.project, 'B1')).not.toHaveProperty(FIELD);
  });

  it('a key that was already orphan before the update stays', () => {
    let base = libProject(libSpec(1), [
      { id: 'B1', type: 'button' },
      { id: 'B2', type: 'button' },
    ]);
    base = setRaw(base, 'B1', { ...valuesOf(base, 'B1'), legacy: null });
    base = setRaw(base, 'B2', { ...valuesOf(base, 'B2'), legacy: 'x' });
    const { model, applied: got } = applied(base, removeSizeSpec());
    expect(valuesOf(got, 'B1')).toHaveProperty('legacy', null);
    expect(valuesOf(got, 'B2')).toHaveProperty('legacy', 'x');
    expect(valuesOf(got, 'B1')).not.toHaveProperty(FIELD);
    annotationsEqual(model, got);
  });

  it('a type that does not resolve in one of the copies changes nothing', () => {
    let base = libProject(libSpec(1), [{ id: 'B1', type: 'button' }]);
    const ghost: Annotation = {
      ...annotationOf(base, 'B1'),
      id: 'X1',
      type: { specId: 'lib', typeId: 'ghost' },
      values: { [FIELD]: null },
    };
    base = { ...base, annotations: [...base.annotations, ghost] };
    const { model, applied: got } = applied(base, removeSizeSpec());
    expect(valuesOf(got, 'X1')).toEqual({ [FIELD]: null });
    annotationsEqual(model, got);
  });

  it('a specialization created by the proposal drops nothing', () => {
    const base = emptyProject();
    const target = libProject(libSpec(1), [{ id: 'B1', type: 'button' }]);
    const result = patchProject(base, computeChanges(base, target));
    expect(result.problems).toEqual([]);
    expect(annotationOf(result.project, 'B1').values).toEqual(
      annotationOf(target, 'B1').values,
    );
    expect(valuesOf(result.project, 'B1')).toHaveProperty(FIELD, null);
  });
});
