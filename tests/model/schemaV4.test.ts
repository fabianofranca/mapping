import { describe, expect, it } from 'vitest';
import {
  ModelError,
  addAnnotation,
  addTableRow,
  addTypedAnnotation,
  annotationDeletionImpact,
  applySpecialization,
  checkSpecApply,
  childTypesOf,
  convertAnnotationToFree,
  deserialize,
  findRefTargets,
  getAnnotationIssues,
  getBacklinks,
  projectIssues,
  layerAnnotationTypes,
  migrations,
  moveTableRow,
  refLabel,
  refsBrokenBy,
  removeAnnotation,
  removeLayer,
  removeSpecialization,
  removeTableRow,
  renameLayer,
  resolveRef,
  serialize,
  setAnnotationParent,
  setFieldValue,
  setLayerColor,
  setTableCell,
  specFiles,
  specializationRemovalImpact,
  specializationUpdateImpact,
  updateEntry,
  updateSpecialization,
  validAnnotationOwners,
  validTypedOwners,
  validateProject,
  type Annotation,
  type Project,
  type Spec,
} from '../../src/model';
// pt-BR kept: shared fixture data (cadastroProject, specProject, sampleProject: Portuguese field keys, names and values) asserted by tests/mcp, tests/components and others
import { expectValid, sampleProject } from './fixtures';
import { legacyJson } from './legacyShape';
import {
  cadastroProject,
  idGen,
  layerOf,
  loadExample,
  loadLegacySdui,
  specProject,
} from './specFixtures';
import { SCHEMA_VERSION } from '../../src/model/types';

/** Version of the SDUI example content (the update tests use the next one). */
const SDUI_VERSION = loadLegacySdui().version;

function annotation(p: Project, id: string): Annotation {
  const a = p.annotations.find((x) => x.id === id);
  if (!a) throw new Error(`annotation ${id} not found`);
  return a;
}

function codeOf(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    if (e instanceof ModelError) return e.code;
    throw e;
  }
}

const issueCodes = (p: Project, id: string) =>
  getAnnotationIssues(p, id).map((i) => (i.key ? `${i.code}:${i.key}` : i.code));

/** Copies the specialization with changes (to simulate a new version). */
function withChanges(spec: Spec, change: (s: Spec) => void): Spec {
  const copy = structuredClone(spec);
  change(copy);
  return copy;
}

describe('migration v3 → v4', () => {
  /** A v3 mapping.json: without `specializations`, `spec`, `type`, `values` or tuple ids. */
  function v3Text(): string {
    const data = legacyJson(sampleProject());
    delete data.specializations;
    delete data.platformRepos;
    const drop = (item: Record<string, unknown>, keys: string[]) =>
      Object.fromEntries(Object.entries(item).filter(([k]) => !keys.includes(k)));
    const layers = (data.layers as Record<string, unknown>[]).map((l) =>
      drop(l, ['spec']),
    );
    const annotations = (data.annotations as Record<string, unknown>[]).map((a) => ({
      ...drop(a, ['type', 'values']),
      entries: (a.entries as Record<string, unknown>[]).map((e) => drop(e, ['id'])),
    }));
    return JSON.stringify({ ...data, schemaVersion: 3, layers, annotations });
  }

  it('opens a v3 as v10: free layers, free annotations and ids on the tuples', () => {
    const result = deserialize(v3Text());
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.migratedFrom).toBe(3);
    const p = result.project;
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
    expect(p.specializations).toEqual([]);
    expect(p.layers.every((l) => l.spec === null)).toBe(true);
    expect(p.annotations.every((a) => a.type === null && a.values === null)).toBe(true);
    const ids = p.annotations.flatMap((a) => a.entries.map((e) => e.id));
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(ids.every((id) => /^[0-9a-f-]{36}$/.test(id))).toBe(true);
    // The pairs stay the same, in the same order.
    expect(annotation(p, 'A1').entries.map((e) => [e.key, e.value])).toEqual([
      ['tipo', 'amassado'],
      ['gravidade', 'média'],
    ]);
  });

  it('the migrated v3 saves as a stable v16', () => {
    const first = deserialize(v3Text());
    if (!first.ok) throw new Error('failed');
    const saved = serialize(first.project);
    expect(JSON.parse(saved).schemaVersion).toBe(SCHEMA_VERSION);
    const again = deserialize(saved);
    if (!again.ok) throw new Error('failed');
    expect(serialize(again.project)).toBe(saved);
  });
});

describe('applying a specialization', () => {
  it('copies to specs/ and creates the layers at the end, with the specialization color and name', () => {
    const p = expectValid(specProject());
    expect(
      p.specializations.map(({ id, version, file }) => ({ id, version, file })),
    ).toEqual([
      { id: 'sdui', version: SDUI_VERSION, file: 'specs/sdui.json' },
      { id: 'data-model', version: 1, file: 'specs/data-model.json' },
    ]);
    expect(p.layers.map((l) => [l.id, l.name, l.color, l.spec])).toEqual([
      ['L1', 'Lataria', '#D32F2F', null],
      ['LM', 'Model', '#757575', null],
      ['LS1', 'Componentes', '#1E88E5', { specId: 'sdui', layerId: 'componentes' }],
      ['LS2', 'Eventos', '#FB8C00', { specId: 'sdui', layerId: 'eventos' }],
      ['LS3', 'Telas', '#00897B', { specId: 'sdui', layerId: 'telas' }],
      ['LD1', 'Classes', '#43A047', { specId: 'data-model', layerId: 'classes' }],
      ['LD2', 'Endpoints', '#8E24AA', { specId: 'data-model', layerId: 'endpoints' }],
    ]);
    expect(layerAnnotationTypes(p, 'LS1').map((t) => t.id)).toEqual([
      'button',
      'input',
      'text',
      'image',
    ]);
    expect(layerAnnotationTypes(p, 'LM')).toEqual([]);
  });

  it('same specialization: a higher version updates; equal or lower does nothing', () => {
    const p = specProject();
    const sdui = loadLegacySdui();
    expect(checkSpecApply(sampleProject(), sdui)).toBe('apply');
    expect(checkSpecApply(p, sdui)).toBe('not-newer');
    expect(checkSpecApply(p, { ...sdui, version: SDUI_VERSION + 1 })).toBe('update');
    expect(codeOf(() => applySpecialization(p, sdui))).toBe('spec-already-applied');
  });

  it('specialization layers: no renaming or deleting; color can change', () => {
    const p = specProject();
    expect(codeOf(() => renameLayer(p, 'LS1', 'Other'))).toBe('spec-layer');
    expect(codeOf(() => removeLayer(p, 'LS1'))).toBe('spec-layer');
    expect(setLayerColor(p, 'LS1', '#123456').layers[2]?.color).toBe('#123456');
  });

  it('an id with odd characters becomes a safe file name', () => {
    const spec = { ...loadLegacySdui(), id: 'a/b c' };
    const p = applySpecialization(sampleProject(), spec, { newId: idGen('X') });
    expect(p.specializations[0]?.file).toBe('specs/a-b-c.json');
  });
});

describe('typed annotations', () => {
  it('are created with the defaults, all fields in the type order and no entries', () => {
    const p = cadastroProject();
    const button = annotation(p, 'AB');
    expect(button.type).toEqual({ specId: 'sdui', typeId: 'button' });
    expect(button.entries).toEqual([]);
    expect(button.values).toEqual({
      id: 'btn_cadastrar',
      texto: 'Cadastrar',
      estilo: 'primary',
      habilitado: 'sim',
    });
    expect(annotation(p, 'AOH').values).toEqual({ acao: 'track', duracaoMs: 500 });
    expect(annotation(p, 'AC').values).toEqual({
      name: 'Contato',
      description: null,
      version: 1,
      reviewedAt: '2026-10-02',
      attributes: [
        {
          _id: 'R1',
          name: 'email',
          type: 'String',
          required: 'yes',
          example: 'ana@exemplo.com',
        },
      ],
    });
    expectValid(p);
    expect(projectIssues(p)).toEqual(
      new Map([['AT', [{ code: 'required-empty', key: 'id' }]]]),
    );
  });

  it('layer and type must match; a specialization layer does not accept a free one', () => {
    const p = cadastroProject();
    const eventos = layerOf(p, 'sdui', 'eventos');
    const base = { id: 'N', markingId: 'MC' };
    expect(
      codeOf(() =>
        addTypedAnnotation(p, {
          ...base,
          layerId: eventos,
          type: { specId: 'sdui', typeId: 'button' },
        }),
      ),
    ).toBe('type-not-in-layer');
    expect(
      codeOf(() =>
        addTypedAnnotation(p, {
          ...base,
          layerId: 'LM',
          type: { specId: 'sdui', typeId: 'button' },
        }),
      ),
    ).toBe('type-not-in-layer');
    expect(
      codeOf(() =>
        addTypedAnnotation(p, {
          ...base,
          layerId: 'LS1',
          type: { specId: 'sdui', typeId: 'nothing' },
        }),
      ),
    ).toBe('unknown-type');
    expect(codeOf(() => addAnnotation(p, { ...base, layerId: 'LS1' }))).toBe(
      'typed-layer',
    );
  });

  it('an explicit id already used by another annotation is refused (duplicate-id)', () => {
    const p = cadastroProject();
    const button = annotation(p, 'AB');
    if (!button.type) throw new Error('AB is not typed');
    const args = {
      markingId: button.markingId,
      layerId: button.layerId,
      type: button.type,
      parentAnnotationId: button.parentAnnotationId,
    };
    expect(codeOf(() => addTypedAnnotation(p, { ...args, id: 'AB' }))).toBe(
      'duplicate-id',
    );
    expectValid(addTypedAnnotation(p, { ...args, id: 'N' }));
  });

  it('requiresOwner: without an owner it is not created; the owner must accept the child', () => {
    const p = cadastroProject();
    const eventos = layerOf(p, 'sdui', 'eventos');
    const onClick = { specId: 'sdui', typeId: 'onClick' };
    // In Age there is only an Input, which does not accept onClick.
    expect(validTypedOwners(p, 'MI', onClick)).toEqual([]);
    expect(
      codeOf(() =>
        addTypedAnnotation(p, {
          id: 'N',
          markingId: 'MI',
          layerId: eventos,
          type: onClick,
        }),
      ),
    ).toBe('owner-required');
    expect(
      codeOf(() =>
        addTypedAnnotation(p, {
          id: 'N',
          markingId: 'MI',
          layerId: eventos,
          type: onClick,
          parentAnnotationId: 'AII',
        }),
      ),
    ).toBe('invalid-annotation-parent');
    expect(validTypedOwners(p, 'MC', onClick).map((a) => a.id)).toEqual(['AB']);
  });

  it('"+ child" buttons from the owner, in the child type layer', () => {
    const p = cadastroProject();
    expect(childTypesOf(p, 'AB').map((c) => [c.type.typeId, c.layer?.id])).toEqual([
      ['onClick', 'LS2'],
      ['onHold', 'LS2'],
    ]);
    expect(childTypesOf(p, 'AIE').map((c) => c.type.typeId)).toEqual(['onChange']);
    expect(childTypesOf(p, 'AT')).toEqual([]);
    expect(childTypesOf(p, 'AU')).toEqual([]);
  });

  it('links: valid owners follow allowedChildren; requiresOwner cannot be left without an owner', () => {
    let p = cadastroProject();
    expect(validAnnotationOwners(p, 'AOC').map((a) => a.id)).toEqual(['AB']);
    expect(codeOf(() => setAnnotationParent(p, 'AOC', null))).toBe('owner-required');
    // A free one can still have any owner from another layer.
    p = addAnnotation(p, { id: 'NL', markingId: 'MC', layerId: 'LM' });
    expect(validAnnotationOwners(p, 'NL').map((a) => a.id)).toEqual(['AB', 'AOC', 'AOH']);
  });

  it('editing values: validates the type; empty text becomes null', () => {
    const p = cadastroProject();
    expect(codeOf(() => setFieldValue(p, 'AB', 'estilo', 'giant'))).toBe(
      'unknown-option',
    );
    expect(codeOf(() => setFieldValue(p, 'AB', 'texto', 3))).toBe('invalid-value');
    expect(codeOf(() => setFieldValue(p, 'AII', 'maxLength', '10'))).toBe(
      'invalid-value',
    );
    expect(codeOf(() => setFieldValue(p, 'AC', 'reviewedAt', '2026-02-30'))).toBe(
      'invalid-value',
    );
    expect(codeOf(() => setFieldValue(p, 'AC', 'attributes', []))).toBe('invalid-value');
    expect(codeOf(() => setFieldValue(p, 'AB', 'extra', 'x'))).toBe('unknown-field');
    expect(codeOf(() => setFieldValue(p, 'AU', 'name', 'x'))).toBe('not-typed');
    expect(codeOf(() => updateEntry(p, 'AB', 'EN', { key: 'a', value: 'b' }))).toBe(
      'typed-annotation',
    );
    expect(
      annotation(setFieldValue(p, 'AII', 'maxLength', 3), 'AII').values?.maxLength,
    ).toBe(3);
    expect(
      annotation(setFieldValue(p, 'AB', 'texto', ''), 'AB').values?.texto,
    ).toBeNull();
    // The key order is kept.
    expect(
      Object.keys(annotation(setFieldValue(p, 'AB', 'id', 'x'), 'AB').values ?? {}),
    ).toEqual(['id', 'texto', 'estilo', 'habilitado']);
  });

  it('table rows with _id: add, edit, reorder and remove', () => {
    let p = cadastroProject();
    p = addTableRow(p, 'AC', 'attributes', 'R2');
    expect(codeOf(() => addTableRow(p, 'AC', 'attributes', 'R2'))).toBe('duplicate-id');
    p = setTableCell(p, 'AC', 'attributes', 'R2', 'name', 'idade');
    p = setTableCell(p, 'AC', 'attributes', 'R2', 'type', 'Int');
    expect(codeOf(() => setTableCell(p, 'AC', 'attributes', 'R2', 'type', 'Float'))).toBe(
      'unknown-option',
    );
    expect(codeOf(() => setTableCell(p, 'AC', 'attributes', 'R9', 'name', 'x'))).toBe(
      'not-found',
    );
    expect(codeOf(() => setTableCell(p, 'AC', 'attributes', 'R2', 'cor', 'x'))).toBe(
      'unknown-field',
    );
    expect(annotation(p, 'AC').values?.attributes).toEqual([
      {
        _id: 'R1',
        name: 'email',
        type: 'String',
        required: 'yes',
        example: 'ana@exemplo.com',
      },
      { _id: 'R2', name: 'idade', type: 'Int', required: 'yes', example: null },
    ]);
    p = moveTableRow(p, 'AC', 'attributes', 'R2', 0);
    const rows = () =>
      (annotation(p, 'AC').values?.attributes as { _id: string }[]).map((r) => r._id);
    expect(rows()).toEqual(['R2', 'R1']);
    p = removeTableRow(p, 'AC', 'attributes', 'R2');
    expect(rows()).toEqual(['R1']);
    expectValid(p);
  });
});

describe('references', () => {
  it('the three formats resolve with the target label', () => {
    let p = cadastroProject();
    expect(refLabel(p, { annotationId: 'AU', entryId: 'EN' })).toBe('User.name');
    expect(refLabel(p, { annotationId: 'AC', key: 'attributes', rowId: 'R1' })).toBe(
      'Contato.email',
    );
    // Simple field with a tag: a "glossary" with the `name` field tagged.
    const glossary: Spec = {
      format: 'mapping-spec',
      formatVersion: 1,
      id: 'glossary',
      name: 'Glossary',
      version: 1,
      layers: [
        {
          id: 'terms',
          name: 'Terms',
          color: '#00ACC1',
          annotationTypes: [
            {
              id: 'term',
              name: 'Term',
              fields: [
                {
                  key: 'name',
                  label: 'term name',
                  type: 'string',
                  tags: ['data-field'],
                },
              ],
            },
          ],
        },
      ],
    };
    p = applySpecialization(p, glossary, { newId: idGen('LG') });
    p = addTypedAnnotation(p, {
      id: 'AG',
      markingId: 'MT',
      layerId: 'LG1',
      type: { specId: 'glossary', typeId: 'term' },
    });
    const ref = { annotationId: 'AG', key: 'name' };
    expect(refLabel(p, ref)).toBe('Term.term name');
    expect(resolveRef(p, ref)?.kind).toBe('field');
    p = setFieldValue(p, 'AIN', 'dado', ref);
    expect(getAnnotationIssues(p, 'AIN')).toEqual([]);
    expect(findRefTargets(p, 'AIN', 'dado').map((t) => t.label)).toContain(
      'Term.term name',
    );
  });

  it('the data selector lists only the accepted targets (free tuples and rows with data-field)', () => {
    const p = cadastroProject();
    expect(
      findRefTargets(p, 'AIN', 'dado').map((t) => [t.label, t.annotation.id]),
    ).toEqual([
      ['User.name', 'AU'],
      ['User.age', 'AU'],
      ['Contato.email', 'AC'],
    ]);
    // Why each target is accepted: a free tuple (no tag) or the row tag.
    expect(findRefTargets(p, 'AIN', 'dado').map((t) => t.tags)).toEqual([
      [],
      [],
      ['data-field'],
    ]);
    // A field that is not a ref has no targets.
    expect(findRefTargets(p, 'AIN', 'id')).toEqual([]);
  });

  it('accepts with only a tag does not list free tuples; accepts with only free does not list rows', () => {
    const sdui = withChanges(loadLegacySdui(), (s) => {
      const input = s.layers[0]?.annotationTypes[1];
      const dado = input?.fields.find((f) => f.key === 'dado');
      if (dado?.type === 'ref') dado.accepts = { tags: ['data-field'] };
      const text = s.layers[0]?.annotationTypes[2];
      const dadoText = text?.fields.find((f) => f.key === 'dado');
      if (dadoText?.type === 'ref') dadoText.accepts = { free: true };
      s.version = SDUI_VERSION + 1;
    });
    const p = updateSpecialization(cadastroProject(), sdui);
    expect(findRefTargets(p, 'AIN', 'dado').map((t) => t.label)).toEqual([
      'Contato.email',
    ]);
    expect(findRefTargets(p, 'AT', 'dado').map((t) => t.label)).toEqual([
      'User.name',
      'User.age',
    ]);
    // The existing reference to a free tuple is no longer accepted.
    expect(issueCodes(p, 'AIN')).toEqual(['ref-not-accepted:dado']);
    expect(
      codeOf(() =>
        setFieldValue(p, 'AIN', 'dado', { annotationId: 'AU', entryId: 'EA' }),
      ),
    ).toBe('ref-not-accepted');
  });

  it('does not accept a reference to the annotation itself nor a nonexistent target', () => {
    const p = cadastroProject();
    expect(
      codeOf(() => setFieldValue(p, 'AIN', 'dado', { annotationId: 'AIN', key: 'id' })),
    ).toBe('self-ref');
    expect(
      codeOf(() => setFieldValue(p, 'AIN', 'dado', { annotationId: 'AU', entryId: 'X' })),
    ).toBe('ref-not-accepted');
    // `{ annotationId }` is the fourth format (whole annotation): valid, but the field does not accept it.
    expect(codeOf(() => setFieldValue(p, 'AIN', 'dado', { annotationId: 'AU' }))).toBe(
      'ref-not-accepted',
    );
    expect(
      annotation(setFieldValue(p, 'AIN', 'dado', null), 'AIN').values?.dado,
    ).toBeNull();
  });

  it('the reference survives renaming the tuple key', () => {
    const p = updateEntry(cadastroProject(), 'AU', 'EN', {
      key: 'renamed',
      value: 'string',
    });
    expect(refLabel(p, annotation(p, 'AIN').values?.dado as never)).toBe('User.renamed');
    expect(getAnnotationIssues(p, 'AIN')).toEqual([]);
  });

  it('deleting the target breaks the reference, without erasing it', () => {
    const p = cadastroProject();
    const op = (x: Project) => removeTableRow(x, 'AC', 'attributes', 'R1');
    expect(refsBrokenBy(p, op)).toBe(1);
    const after = op(p);
    expect(annotation(after, 'AIE').values?.dado).toEqual({
      annotationId: 'AC',
      key: 'attributes',
      rowId: 'R1',
    });
    expect(issueCodes(after, 'AIE')).toEqual(['broken-ref:dado']);
    expect(refLabel(after, { annotationId: 'AC', key: 'attributes', rowId: 'R1' })).toBe(
      '(broken reference)',
    );
    // Deleting the annotation that owns the tuples breaks the two references to it.
    expect(annotationDeletionImpact(p, 'AU')).toEqual({ annotations: 1, brokenRefs: 2 });
    expect(issueCodes(removeAnnotation(p, 'AU'), 'AII')).toEqual(['broken-ref:dado']);
  });

  it('backlinks: who points to each tuple or row', () => {
    const p = cadastroProject();
    expect(
      getBacklinks(p, 'AU').map((b) => [
        b.source.id,
        b.key,
        'entryId' in b.ref && b.ref.entryId,
      ]),
    ).toEqual([
      ['AIN', 'dado', 'EN'],
      ['AII', 'dado', 'EA'],
    ]);
    expect(getBacklinks(p, 'AC').map((b) => b.source.id)).toEqual(['AIE']);
    expect(getBacklinks(p, 'AB')).toEqual([]);
  });
});

describe('removing a specialization', () => {
  it('delete data: layers, annotations and linked ones in other layers, with counts', () => {
    let p = cadastroProject();
    // A free annotation linked to the Button goes along.
    p = addAnnotation(p, { id: 'NL', markingId: 'MC', layerId: 'LM' });
    p = setAnnotationParent(p, 'NL', 'AB');
    const impact = specializationRemovalImpact(p, 'sdui', 'delete');
    expect(impact.annotations).toBe(9);
    expect([...impact.byLayer]).toEqual([
      ['LS1', 5],
      ['LS2', 3],
      ['LM', 1],
    ]);
    expect(impact.brokenRefs).toBe(0);
    const after = expectValid(removeSpecialization(p, 'sdui', 'delete'));
    expect(after.specializations.map((s) => s.id)).toEqual(['data-model']);
    expect(after.layers.map((l) => l.id)).toEqual(['L1', 'LM', 'LD1', 'LD2']);
    expect(after.annotations.map((a) => a.id)).toEqual(['AU', 'AC', 'AE']);
    expect(specFiles(after).has('specs/sdui.json')).toBe(false);
  });

  it('deleting the model data breaks the references coming from SDUI', () => {
    const p = cadastroProject();
    expect(specializationRemovalImpact(p, 'data-model', 'delete').brokenRefs).toBe(1);
    const after = removeSpecialization(p, 'data-model', 'delete');
    expect(issueCodes(after, 'AIE')).toEqual(['broken-ref:dado']);
  });

  it('deleting the last specialization can leave the project without layers', () => {
    let p = specProject();
    p = p.layers.filter((l) => !l.spec).reduce((acc, l) => removeLayer(acc, l.id), p);
    p = removeSpecialization(p, 'data-model', 'delete');
    expect(removeSpecialization(p, 'sdui', 'delete').layers).toEqual([]);
    expect(removeSpecialization(p, 'sdui', 'convert').layers.every((l) => !l.spec)).toBe(
      true,
    );
  });

  it('convert: free layers and annotations, flattened table and ref as text', () => {
    const p = cadastroProject();
    const impact = specializationRemovalImpact(p, 'data-model', 'convert');
    expect(impact.annotations).toBe(2);
    expect(impact.brokenRefs).toBe(1);
    const after = expectValid(
      removeSpecialization(p, 'data-model', 'convert', { newId: idGen('EC') }),
    );
    expect(after.specializations.map((s) => s.id)).toEqual(['sdui']);
    expect(after.layers.find((l) => l.id === 'LD1')).toEqual({
      id: 'LD1',
      name: 'Classes',
      color: '#43A047',
      spec: null,
    });
    const klass = annotation(after, 'AC');
    expect(klass.name).toBe('Contato');
    expect(klass.type).toBeNull();
    expect(klass.values).toBeNull();
    expect(klass.entries).toEqual([
      { id: 'EC1', key: 'name', value: 'Contato' },
      { id: 'EC2', key: 'version', value: '1' },
      { id: 'EC3', key: 'reviewedAt', value: '2026-10-02' },
      { id: 'EC4', key: 'attributes[1].name', value: 'email' },
      { id: 'EC5', key: 'attributes[1].type', value: 'String' },
      { id: 'EC6', key: 'attributes[1].required', value: 'yes' },
      { id: 'EC7', key: 'attributes[1].example', value: 'ana@exemplo.com' },
    ]);
    expect(annotation(after, 'AE').name).toBe('Endpoint');
    // The e-mail Input breaks; the name and age ones point to the free User.
    expect(issueCodes(after, 'AIE')).toEqual(['broken-ref:dado']);
    expect(getAnnotationIssues(after, 'AIN')).toEqual([]);
    expect(getAnnotationIssues(after, 'AII')).toEqual([]);
  });

  it('convert the SDUI: ref becomes "→ label" and links are kept', () => {
    const p = cadastroProject();
    const after = expectValid(
      removeSpecialization(p, 'sdui', 'convert', { newId: idGen('EC') }),
    );
    const input = annotation(after, 'AIE');
    expect(input.name).toBe('Input');
    expect(input.entries.map((e) => `${e.key}: ${e.value}`)).toEqual([
      'id: input_email',
      'tipo: email',
      'obrigatorio: sim',
      'dado: → Contato.email',
    ]);
    const click = annotation(after, 'AOC');
    expect(click.parentAnnotationId).toBe('AB');
    expect(click.entries.map((e) => `${e.key}: ${e.value}`)).toEqual([
      'acao: submit',
      'destino: /usuarios',
      'parametros[1].nome: origem',
      'parametros[1].valor: cadastro',
    ]);
    expect(annotation(after, 'AOH').entries.map((e) => `${e.key}: ${e.value}`)).toEqual([
      'acao: track',
      'duracaoMs: 500',
    ]);
    expect(projectIssues(after).size).toBe(0);
  });
});

describe('updating a specialization', () => {
  /** SDUI v2: new "States" layer, "Eventos" removed, "Componentes" renamed. */
  function sduiV2(): Spec {
    return withChanges(loadLegacySdui(), (s) => {
      s.version = SDUI_VERSION + 1;
      const componentes = s.layers[0];
      if (!componentes) throw new Error('no layer');
      componentes.name = 'Screen components';
      for (const type of componentes.annotationTypes) delete type.allowedChildren;
      s.layers = [
        componentes,
        {
          id: 'states',
          name: 'States',
          color: '#5E35B1',
          annotationTypes: [{ id: 'state', name: 'State', fields: [] }],
        },
      ];
    });
  }

  it('creates the new ones, keeps color and annotations of the existing ones and frees the ones that vanished', () => {
    let p = setLayerColor(cadastroProject(), 'LS1', '#000000');
    const impact = specializationUpdateImpact(p, sduiV2());
    expect(impact.addedLayers.map((l) => l.id)).toEqual(['states']);
    expect(impact.freedLayers.map((l) => l.id)).toEqual(['LS2', 'LS3']);
    p = expectValid(updateSpecialization(p, sduiV2(), { newId: idGen('N') }));
    expect(p.specializations.find((s) => s.id === 'sdui')?.version).toBe(
      SDUI_VERSION + 1,
    );
    expect(
      p.layers
        .filter((l) => l.id.startsWith('LS') || l.id.startsWith('N'))
        .map((l) => [l.id, l.name, l.color, l.spec?.layerId ?? null]),
    ).toEqual([
      ['LS1', 'Screen components', '#000000', 'componentes'],
      ['LS2', 'Eventos', '#FB8C00', null],
      ['LS3', 'Telas', '#00897B', null],
      // N1…N8 went to the tuples of the converted events.
      ['N9', 'States', '#5E35B1', 'states'],
    ]);
    // Events became free, keeping the link with the Button.
    const click = annotation(p, 'AOC');
    expect(click.type).toBeNull();
    expect(click.name).toBe('onClick');
    expect(click.parentAnnotationId).toBe('AB');
    expect(annotation(p, 'AB').type).toEqual({ specId: 'sdui', typeId: 'button' });
    expect(codeOf(() => updateSpecialization(p, sduiV2()))).toBe('spec-not-newer');
  });

  it('annotations that became invalid do not change: they become issues', () => {
    const v2 = withChanges(loadLegacySdui(), (s) => {
      s.version = SDUI_VERSION + 1;
      const [button, input, , image] = s.layers[0]?.annotationTypes ?? [];
      if (!button || !input || !image) throw new Error('types');
      // New required field and removed option.
      button.fields.push({ key: 'accessibility', type: 'string', required: true });
      const estilo = button.fields.find((f) => f.key === 'estilo');
      if (estilo?.type === 'enum') estilo.options = ['secondary', 'text'];
      button.allowedChildren = ['onHold'];
      // Removed type.
      const layer = s.layers[0];
      if (layer)
        layer.annotationTypes = layer.annotationTypes.filter((t) => t.id !== 'text');
    });
    const before = cadastroProject();
    const p = updateSpecialization(before, v2);
    expect(annotation(p, 'AB')).toEqual(annotation(before, 'AB'));
    expect(issueCodes(p, 'AB')).toEqual([
      'unknown-option:estilo',
      'required-empty:accessibility',
    ]);
    expect(issueCodes(p, 'AOC')).toEqual(['owner-not-allowed']);
    expect(issueCodes(p, 'AT')).toEqual(['unknown-type']);
    // Removed type: read-only, with the conversion to free.
    expect(codeOf(() => setFieldValue(p, 'AT', 'id', 'x'))).toBe('unknown-type');
    const converted = convertAnnotationToFree(p, 'AT', { newId: idGen('E') });
    expect(annotation(converted, 'AT').entries).toEqual([
      { id: 'E1', key: 'conteudo', value: 'Crie sua conta' },
      { id: 'E2', key: 'estilo', value: 'corpo' },
    ]);
  });

  it('a target that lost its tag leaves the reference "not accepted"', () => {
    const v2 = withChanges(loadExample('data-model'), (s) => {
      s.version = SDUI_VERSION + 1;
      const attributes = s.layers[0]?.annotationTypes[0]?.fields.find(
        (f) => f.key === 'attributes',
      );
      if (attributes?.type === 'table') delete attributes.tags;
    });
    const p = updateSpecialization(cadastroProject(), v2);
    expect(issueCodes(p, 'AIE')).toEqual(['ref-not-accepted:dado']);
  });
});

describe('issues and invariants', () => {
  /** Simulates an external file edited by hand: swaps an annotation. */
  function patch(p: Project, id: string, change: Partial<Annotation>): Project {
    return {
      ...p,
      annotations: p.annotations.map((a) => (a.id === id ? { ...a, ...change } : a)),
    };
  }

  it('covers all the reasons of 13.5', () => {
    const p = cadastroProject();
    const values = annotation(p, 'AIE').values ?? {};
    const bad = patch(p, 'AIE', {
      values: { ...values, maxLength: 'ten', tipo: 'cpf', extra: 1, placeholder: null },
    });
    expect(issueCodes(bad, 'AIE')).toEqual([
      'unknown-field:extra',
      'unknown-option:tipo',
      'invalid-value:maxLength',
    ]);
    const rows = patch(p, 'AC', {
      values: {
        ...(annotation(p, 'AC').values ?? {}),
        attributes: [{ _id: 'R1', name: '', type: 'Text' }],
      },
    });
    expect(getAnnotationIssues(rows, 'AC')).toEqual([
      { code: 'required-empty', key: 'attributes', rowId: 'R1', column: 'name' },
      { code: 'unknown-option', key: 'attributes', rowId: 'R1', column: 'type' },
    ]);
    expect(issueCodes(patch(p, 'AOC', { parentAnnotationId: null }), 'AOC')).toEqual([
      'missing-owner',
    ]);
    expect(issueCodes(patch(p, 'AOC', { layerId: 'LS1' }), 'AOC')).toEqual([
      'layer-mismatch',
    ]);
    expect(issueCodes(patch(p, 'AU', { layerId: 'LS1' }), 'AU')).toEqual([
      'layer-mismatch',
    ]);
    expect(
      issueCodes(
        patch(p, 'AIN', { type: { specId: 'sdui', typeId: 'vanished' } }),
        'AIN',
      ),
    ).toEqual(['unknown-type']);
    expect(
      issueCodes(
        patch(p, 'AIN', {
          values: { ...(annotation(p, 'AIN').values ?? {}), dado: 'User.name' },
        }),
        'AIN',
      ),
    ).toEqual(['invalid-value:dado']);
  });

  it('issues do not prevent opening; repeated tuple and row ids do', () => {
    const p = cadastroProject();
    const external = patch(p, 'AOC', { parentAnnotationId: null, layerId: 'LS1' });
    const loaded = deserialize(serialize(external), migrations, specFiles(external));
    expect(loaded.ok).toBe(true);

    const dupEntry = patch(p, 'AU', {
      entries: [
        { id: 'EN', key: 'name', value: 'string' },
        { id: 'EN', key: 'age', value: 'number' },
      ],
    });
    expect(validateProject(dupEntry).map((i) => i.code)).toEqual(['duplicate-entry-id']);
    const dupRow = patch(p, 'AC', {
      values: {
        ...(annotation(p, 'AC').values ?? {}),
        attributes: [{ _id: 'R1' }, { _id: 'R1' }],
      },
    });
    expect(validateProject(dupRow).map((i) => i.code)).toEqual(['duplicate-row-id']);
  });
});

describe('v4 serialization', () => {
  it('lossless round-trip, with native JSON values', () => {
    const p = cadastroProject();
    const text = serialize(p);
    const data = JSON.parse(text);
    expect(data.specializations).toEqual([
      { id: 'sdui', version: SDUI_VERSION, file: 'specs/sdui.json' },
      { id: 'data-model', version: 1, file: 'specs/data-model.json' },
    ]);
    const klass = data.annotations.find((a: { id: string }) => a.id === 'AC');
    expect(klass.values.version).toBe(1);
    expect(klass.values.reviewedAt).toBe('2026-10-02');
    expect(klass.values.attributes[0]._id).toBe('R1');
    expect(klass.entries).toEqual([]);
    const user = data.annotations.find((a: { id: string }) => a.id === 'AU');
    expect(user.type).toBeNull();
    expect(user.values).toBeNull();
    expect(user.entries[0]).toEqual({ id: 'EN', key: 'name', value: 'string' });
    const input = data.annotations.find((a: { id: string }) => a.id === 'AIN');
    expect(input.values.dado).toEqual({ annotationId: 'AU', entryId: 'EN' });
    expect(Object.keys(data.layers[2])).toEqual(['id', 'name', 'color', 'spec']);
    expect(Object.keys(input)).toEqual([
      'id',
      'markingId',
      'layerId',
      'name',
      'parentAnnotationId',
      'parentRole',
      'type',
      'values',
      'entries',
    ]);

    const loaded = deserialize(text, migrations, specFiles(p));
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
    expect(loaded.specWarnings).toEqual([]);
    expect(loaded.project).toEqual(p);
    expect(serialize(loaded.project)).toBe(text);
  });

  it('missing or invalid copy in specs/: opens with a warning and the annotations become pending', () => {
    const p = cadastroProject();
    const files = specFiles(p);
    files.delete('specs/sdui.json');
    files.set('specs/data-model.json', '{"format": "other"}');
    const loaded = deserialize(serialize(p), migrations, files);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.error));
    expect(loaded.specWarnings.map((w) => [w.specId, w.problem])).toEqual([
      ['sdui', 'missing'],
      ['data-model', 'invalid'],
    ]);
    expect(loaded.project.specializations.every((s) => s.spec === null)).toBe(true);
    expect(issueCodes(loaded.project, 'AB')).toEqual(['unknown-type']);
  });

  it('rejects a typed one with entries and a free one with values', () => {
    const data = JSON.parse(serialize(cadastroProject()));
    data.annotations[0].values = {};
    expect(deserialize(JSON.stringify(data))).toMatchObject({
      ok: false,
      error: { code: 'invalid-schema' },
    });
  });
});
