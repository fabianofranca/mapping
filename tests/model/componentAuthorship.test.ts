// AU5 of #4196 (decisions 20 to 22): the `$author.*` and `$editor.*` pseudo-fields and the author chip.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawingValues, type Project, type SpecAnnotationType } from '../../src/model';
import { authorshipDrawingValues } from '../../src/model/components/authorship';
import type {
  ComponentFile,
  FieldValues,
} from '../../src/model/components/componentFormat';
import {
  isReservedFieldName,
  referencedFields,
} from '../../src/model/components/expressions';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../src/model/components/instantiate';
import { parseComponent } from '../../src/model/components/parseComponent';
import { walk, type TextNode } from '../../src/model/components/scene';
import { validateLibrary } from '../../src/model/library';
import { peopleLookupOf, type PeopleLookup } from '../../src/model/mentions';
import { peopleDirectory } from '../../src/model/peopleDirectory';
import { createPerson } from '../../src/model/people';
import { project } from '../support/mentionProject';

const V4 = 'only allowed with formatVersion 4';
const ANA = { name: 'Ana Old', email: 'ana@x.org' };
const BRUNO = { name: 'Bruno Lima', email: 'bruno@x.org' };
// 2026-03-05 23:30 UTC is still the 5th in the zones the suite runs in (TZ is fixed to UTC below).
const CREATED = '2026-03-05T23:30:00.000Z';
const EDITED = '2026-04-10T08:00:00.000Z';

const PEOPLE: PeopleLookup = peopleLookupOf(
  peopleDirectory(
    [createPerson({ id: 'p1', name: 'Ana Souza', email: 'ana@x.org', at: CREATED })],
    [],
  ),
);

let zone: string | undefined;
beforeEach(() => {
  zone = process.env['TZ'];
  process.env['TZ'] = 'UTC';
});
afterEach(() => {
  if (zone === undefined) delete process.env['TZ'];
  else process.env['TZ'] = zone;
  vi.restoreAllMocks();
});

function stamped(created?: object, edited?: object): Project {
  const p = project({});
  return {
    ...p,
    markings: p.markings.map((m) => ({
      ...m,
      ...(created === undefined ? {} : { created }),
      ...(edited === undefined ? {} : { edited }),
    })),
  } as Project;
}

function valuesOf(p: Project, people?: PeopleLookup): FieldValues {
  const annotation = p.annotations[0]!;
  const spec = p.specializations[0]!.spec!;
  const type = spec.layers[0]!.annotationTypes[0] as SpecAnnotationType;
  return drawingValues(p, annotation, type, undefined, people).values;
}

describe('drawingValues: $author.* and $editor.*', () => {
  it('gives the current name, the @Name mention and the creation date', () => {
    const v = valuesOf(stamped({ by: ANA, at: CREATED }), PEOPLE);
    expect(v['$author.name']).toBe('Ana Souza');
    expect(v['$author.mention']).toBe('@Ana Souza');
    expect(v['$author.date']).toBe('2026-03-05');
  });

  it('falls back to the stored name without a profile', () => {
    const v = valuesOf(stamped({ by: ANA, at: CREATED }));
    expect(v['$author.name']).toBe('Ana Old');
    expect(v['$author.mention']).toBe('@Ana Old');
  });

  it('writes the date in the local time zone of the machine', () => {
    process.env['TZ'] = 'Pacific/Auckland';
    const v = valuesOf(stamped({ at: '2026-03-05T23:30:00.000Z' }));
    expect(v['$author.date']).toBe('2026-03-06');
  });

  it('sets $editor.* only when someone else edited', () => {
    const other = valuesOf(
      stamped({ by: ANA, at: CREATED }, { by: BRUNO, at: EDITED }),
      PEOPLE,
    );
    expect(other['$editor.name']).toBe('Bruno Lima');
    expect(other['$editor.mention']).toBe('@Bruno Lima');
    expect(other['$editor.date']).toBe('2026-04-10');
    const same = valuesOf(
      stamped(
        { by: ANA, at: CREATED },
        { by: { name: 'Ana', email: 'ANA@x.org' }, at: EDITED },
      ),
      PEOPLE,
    );
    expect(same['$editor.name']).toBeUndefined();
    expect(same['$editor.mention']).toBeUndefined();
    expect(same['$editor.date']).toBeUndefined();
  });

  it('gives the date only when an editor has no name', () => {
    const v = valuesOf(stamped({ by: ANA, at: CREATED }, { at: EDITED }));
    expect(v['$editor.name']).toBeUndefined();
    expect(v['$editor.mention']).toBeUndefined();
    expect(v['$editor.date']).toBe('2026-04-10');
    const noCreator = valuesOf(stamped({ at: CREATED }, { by: BRUNO, at: EDITED }));
    expect(noCreator['$editor.date']).toBe('2026-04-10');
    expect(noCreator['$author.name']).toBeUndefined();
  });

  it('is empty without stamps and for an annotation with no marking', () => {
    const v = valuesOf(stamped());
    for (const key of [
      '$author.name',
      '$author.mention',
      '$author.date',
      '$editor.name',
      '$editor.mention',
      '$editor.date',
    ])
      expect(v[key]).toBeUndefined();
    expect(v['$mentionFaces']).toBeUndefined();
    const orphan = { ...stamped({ by: ANA, at: CREATED }), markings: [] } as Project;
    expect(valuesOf(orphan)['$author.name']).toBeUndefined();
    expect(authorshipDrawingValues(undefined, PEOPLE)).toEqual({ values: {}, faces: [] });
  });

  it('adds the emails to the mention faces and keeps the stored mention text', () => {
    const p = stamped({ by: ANA, at: CREATED }, { by: BRUNO, at: EDITED });
    const v = valuesOf(p, PEOPLE);
    expect(v['$mentionText.$author.mention']).toBe('@[ana@x.org]');
    expect(v['$mentionText.$editor.mention']).toBe('@[bruno@x.org]');
    const faces = v['$mentionFaces'] as unknown as { email: string; name: string }[];
    expect(faces.map((f) => [f.email, f.name])).toEqual([
      ['ana@x.org', 'Ana Souza'],
      ['bruno@x.org', 'Bruno Lima'],
    ]);
  });
});

function component(template: unknown, formatVersion = 4, extra: object = {}): unknown {
  return {
    format: 'mapping-component',
    formatVersion,
    id: 'c',
    name: 'C',
    size: { width: 200, height: 40 },
    template,
    ...extra,
  };
}

const label = (cited: string): unknown => ({
  type: 'frame',
  layout: { type: 'none' },
  children: [{ type: 'text', name: 'label', text: { $field: cited, default: '' } }],
});

function parsed(json: unknown): ComponentFile {
  const result = parseComponent(json);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.component;
}

describe('the author chip', () => {
  const file = (markdown: unknown): ComponentFile =>
    parsed(
      component({
        type: 'frame',
        layout: { type: 'none' },
        children: [
          {
            type: 'text',
            name: 'label',
            anchors: { left: 0, top: 0 },
            width: 200,
            height: 'hug',
            runs: [{ markdown }],
            font: { size: 14, lineHeight: 16.8 },
            color: '#102030',
          },
        ],
      }),
    );

  function drawn(markdown: unknown): TextNode {
    const values = valuesOf(stamped({ by: ANA, at: CREATED }), PEOPLE);
    const f = file(markdown);
    const options = { measure: approximateMeasurer };
    const { height } = measureComponent(f, values, { width: 200, height: null }, options);
    const { root } = instantiate(f, values, { x: 0, y: 0, width: 200, height }, options);
    return [...walk(root)].find((n): n is TextNode => n.type === 'text')!;
  }

  it('draws one chip for a bare $author.mention', () => {
    const node = drawn({ $field: '$author.mention' });
    const chips = (node.runs ?? []).filter((r) => r.avatar !== undefined);
    expect(chips).toHaveLength(1);
    expect(chips[0]!.text).toBe('Ana Souza');
    expect(chips[0]!.avatar).toMatchObject({ initials: 'AS', person: 'p1' });
  });

  it('draws @Name for any other expression around it', () => {
    const node = drawn({ $concat: ['By ', { $field: '$author.mention' }] });
    expect((node.runs ?? []).filter((r) => r.avatar !== undefined)).toHaveLength(0);
    expect(node.text).toContain('@Ana Souza');
  });
});

describe('the engine', () => {
  const values = { '$author.name': 'Ana', '$author.date': '2026-03-05' } as FieldValues;

  it('reads the values in the template', () => {
    const f = parsed(component(label('$author.name')));
    const { root } = instantiate(
      f,
      values,
      { x: 0, y: 0, ...f.size },
      {
        measure: approximateMeasurer,
      },
    );
    const node = [...walk(root)].find((n) => n.name === 'label') as TextNode;
    expect(node.text).toBe('Ana');
  });

  it('does not hand the values to the inner instance of a component node', () => {
    // The node is a placeholder with the inner component's id and size: it carries no values, and the inner
    // instance is drawn on its own with the values of its own annotation (a library passes them as props).
    const outer = parsed(
      component({
        type: 'frame',
        layout: { type: 'none' },
        children: [{ type: 'component', id: 'inner', width: 200, height: 40 }],
      }),
    );
    const { root } = instantiate(
      outer,
      values,
      { x: 0, y: 0, ...outer.size },
      { measure: approximateMeasurer },
    );
    const nodes = [...walk(root)];
    expect(JSON.stringify(nodes)).not.toContain('Ana');
  });

  it('is not a field of the type (reserved)', () => {
    expect(isReservedFieldName('$author.name')).toBe(true);
    expect(isReservedFieldName('$editor.date')).toBe(true);
    expect([...referencedFields(label('$author.date'))]).toEqual([]);
  });

  it('sizes a hug instance by $author.date read in sizing', () => {
    const f = parsed(
      component(label('x'), 4, {
        sizing: {
          width: { $switch: '$author.date', cases: { '2026-03-05': 300 }, default: 100 },
        },
      }),
    );
    expect(f.sizing).toBeDefined();
  });
});

describe('parseComponent', () => {
  const names = [
    '$author.name',
    '$author.mention',
    '$author.date',
    '$editor.name',
    '$editor.mention',
    '$editor.date',
  ];

  it.each(names)('accepts %s in formatVersion 4', (name) => {
    expect(parseComponent(component(label(name))).ok).toBe(true);
  });

  it.each(names)('refuses %s before formatVersion 4', (name) => {
    const result = parseComponent(component(label(name), 3));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join('\n')).toContain(V4);
  });

  it.each(['$author.photo', '$editor.email', '$author.'])(
    'says %s does not exist',
    (name) => {
      const result = parseComponent(component(label(name)));
      expect(result.ok).toBe(false);
      if (!result.ok)
        expect(result.errors.join('\n')).toContain(`field does not exist: ${name}`);
    },
  );

  it('accepts the names in sizing and refuses a wrong one there', () => {
    const ok = parseComponent(
      component(label('x'), 4, {
        sizing: { width: { $field: '$author.date', default: 100 } },
      }),
    );
    expect(ok.ok).toBe(true);
    const bad = parseComponent(
      component(label('x'), 4, {
        sizing: { width: { $field: '$author.photo', default: 100 } },
      }),
    );
    expect(bad.ok).toBe(false);
  });
});

describe('the library validator', () => {
  it('does not report the names as undeclared fields', () => {
    const spec = {
      format: 'mapping-spec',
      formatVersion: 4,
      id: 'au',
      name: 'Au',
      version: 1,
      layers: [
        {
          id: 'l',
          name: 'L',
          color: '#112233',
          annotationTypes: [
            { id: 'pad', name: 'Pad', component: 'components/pad.json', fields: [] },
          ],
        },
      ],
    };
    const result = validateLibrary({
      specPath: 'au.spec.json',
      files: [
        { path: 'au.spec.json', text: JSON.stringify(spec) },
        {
          path: 'components/pad.json',
          text: JSON.stringify({
            ...(component({
              type: 'frame',
              layout: { type: 'none' },
              children: [
                { type: 'text', text: { $field: '$author.name', default: '' } },
                { type: 'text', text: { $field: '$editor.date', default: '' } },
              ],
            }) as object),
            id: 'pad',
          }),
        },
      ],
    });
    const found = [...result.errors, ...result.warnings]
      .map((i) => `${i.path}: ${i.message}`)
      .filter((m) => m.includes('does not declare') || m.includes('does not exist'));
    expect(found).toEqual([]);
  });
});
