// The readers of a `person` value (stage #4149, MN1, decision 12): the panel text, the pairs of a free copy, the
// code hints, the migrations and the batch read an email, or a list of emails on a `multiple` field, as it is stored.
import { describe, expect, it } from 'vitest';
import {
  ModelError,
  addTypedAnnotation,
  applySpecialization,
  buildFormatInput,
  codeBlueprint,
  createBatchAnnotation,
  createMarking,
  parseSpec,
  projectIndex,
  runLibraryMigrations,
  typedDisplayLines,
  typedValuesToPairs,
  updateBatchAnnotation,
  type AnnotationResolver,
  type JsonValue,
  type Project,
  type Spec,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { idGen } from './specFixtures';

function cardSpec(version: number, over: Record<string, unknown> = {}): Spec {
  const result = parseSpec({
    format: 'mapping-spec',
    formatVersion: 39,
    id: 'people',
    name: 'People',
    version,
    platforms: [{ id: 'web', name: 'Web', language: 'typescript' }],
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'card',
            name: 'Card',
            code: {
              web: {
                symbol: 'Card',
                path: 'src/Card.tsx',
                params: { owner: 'owner', watchers: 'watchers', note: 'note' },
              },
            },
            fields: [
              { key: 'owner', type: 'person' },
              { key: 'watchers', type: 'person', multiple: true },
              { key: 'note', type: 'string', mentions: true },
            ],
          },
        ],
      },
    ],
    ...over,
  });
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.spec;
}

function project(values: Record<string, JsonValue>, spec = cardSpec(1)): Project {
  let p = applySpecialization(emptyProject(), spec, { newId: () => 'LP' });
  p = createMarking(p, {
    id: 'M1',
    containerId: null,
    rect: { x: 0, y: 0, width: 100, height: 50 },
  });
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LP',
    type: { specId: 'people', typeId: 'card' },
  });
  return {
    ...p,
    annotations: p.annotations.map((a) =>
      a.id === 'A1' ? { ...a, values: { ...a.values, ...values } } : a,
    ),
  };
}

const annotation = (p: Project) => p.annotations.find((a) => a.id === 'A1')!;

describe('the panel and the list', () => {
  it('shows an email as it is and a list of emails joined by a comma', () => {
    const p = project({ owner: 'ana@x.org', watchers: ['bia@x.org', 'caio@x.org'] });
    const lines = typedDisplayLines(p, annotation(p), { tables: 'full' });
    expect(
      lines.map((l) => (l.kind === 'value' ? [l.label, l.text, l.alert] : null)),
    ).toEqual([
      ['owner', 'ana@x.org', false],
      ['watchers', 'bia@x.org, caio@x.org', false],
    ]);
  });

  it('puts a stored value that is not an email in alert', () => {
    const p = project({ owner: 'ana' });
    const [line] = typedDisplayLines(p, annotation(p), { tables: 'full' });
    expect(line).toMatchObject({ kind: 'value', text: 'ana', alert: true });
  });

  it('leaves an empty person out', () => {
    const p = project({ owner: null, watchers: [] });
    expect(typedDisplayLines(p, annotation(p), { tables: 'full' })).toEqual([]);
  });

  it('the pairs of a free copy read the list as text, not as table rows', () => {
    const p = project({ owner: 'ana@x.org', watchers: ['bia@x.org', 'caio@x.org'] });
    expect(typedValuesToPairs(p, annotation(p))).toEqual([
      { key: 'owner', value: 'ana@x.org' },
      { key: 'watchers', value: 'bia@x.org, caio@x.org' },
    ]);
  });
});

describe('get_code_hints', () => {
  const params = (p: Project) =>
    codeBlueprint(p, 'M1', 'web').root.annotations[0]!.params.map((x) => [
      x.key,
      x.value,
    ]);

  it('passes the stored email, the list as it is, and null for an empty person', () => {
    expect(
      params(project({ owner: 'ana@x.org', watchers: ['bia@x.org', 'caio@x.org'] })),
    ).toEqual([
      ['owner', 'ana@x.org'],
      ['watchers', ['bia@x.org', 'caio@x.org']],
      ['note', null],
    ]);
    expect(params(project({ owner: null, watchers: [] }))).toEqual([
      ['owner', null],
      ['watchers', null],
      ['note', null],
    ]);
  });
});

describe('library migrations', () => {
  it('fill-field swaps a stored value that is not an email, with a loss, and keeps a valid one', () => {
    const next = cardSpec(2, {
      migrations: [
        {
          from: 1,
          to: 2,
          steps: [
            { op: 'fill-field', type: 'card', field: 'owner', default: 'team@x.org' },
          ],
        },
      ],
    });
    const bad = runLibraryMigrations(project({ owner: 'ana' }), next, 1, {
      newId: idGen('N'),
    });
    expect(annotation(bad.project).values?.owner).toBe('team@x.org');
    expect(bad.losses).toMatchObject([
      { reason: 'replaced-value', field: 'owner', value: 'ana' },
    ]);
    const good = runLibraryMigrations(project({ owner: 'ana@x.org' }), next, 1, {
      newId: idGen('N'),
    });
    expect(annotation(good.project).values?.owner).toBe('ana@x.org');
    expect(good.losses).toEqual([]);
  });
});

describe('the batch', () => {
  const resolver: AnnotationResolver = {
    marking: (ref) => ref,
    annotation: (ref) => ref,
    layer: (ref, p) => {
      const layer = projectIndex(p).layers.get(ref);
      if (!layer) throw new Error(`layer not found: ${ref}`);
      return layer;
    },
    type: (ref) => {
      const [specId, typeId] = ref.split('/');
      return { specId: specId!, typeId: typeId! };
    },
    rowAlias: () => {
      throw new Error('no row alias');
    },
    aliasTaken: () => false,
    markingLabel: (_p, id) => id,
  };

  const base = () => project({});
  const codeOf = (fn: () => unknown): string | null => {
    try {
      fn();
      return null;
    } catch (e) {
      return e instanceof ModelError ? e.code : String(e);
    }
  };

  it('stores a valid person and a list, and clears an empty one to null', () => {
    const made = createBatchAnnotation(resolver, base(), {
      marking: 'M1',
      type: 'people/card',
      values: { owner: 'ana@x.org', watchers: ['bia@x.org'] },
    });
    const a = made.project.annotations.find((x) => x.id === made.annotationId)!;
    expect(a.values?.owner).toBe('ana@x.org');
    expect(a.values?.watchers).toEqual(['bia@x.org']);
    const cleared = updateBatchAnnotation(resolver, made.project, {
      annotation: made.annotationId,
      values: { owner: '', watchers: [] },
    });
    const c = cleared.project.annotations.find((x) => x.id === made.annotationId)!;
    expect(c.values?.owner).toBeNull();
    expect(c.values?.watchers).toBeNull();
  });

  it('refuses a value that is not an email as invalid-value', () => {
    expect(
      codeOf(() =>
        createBatchAnnotation(resolver, base(), {
          marking: 'M1',
          type: 'people/card',
          values: { owner: 'ana' },
        }),
      ),
    ).toBe('invalid-value');
  });
});

describe('the format plugin input', () => {
  it('hands the plugin the stored email and the list of emails as they are, and null when empty', () => {
    const spec = cardSpec(1, {
      fileFormats: [
        {
          id: 'cards',
          name: 'Cards',
          extension: 'txt',
          plugin: 'plugins/cards.js',
          contract: 1,
        },
      ],
    });
    const valuesOf = (values: Record<string, JsonValue>) => {
      const p = project(values, spec);
      const input = buildFormatInput(p, 'people/cards', { projectName: 'shop' });
      return input.annotations[0]!.values;
    };
    expect(
      valuesOf({ owner: 'ana@x.org', watchers: ['bia@x.org', 'caio@x.org'] }),
    ).toMatchObject({
      owner: 'ana@x.org',
      watchers: ['bia@x.org', 'caio@x.org'],
    });
    expect(valuesOf({ owner: null })).toMatchObject({ owner: null });
  });
});
