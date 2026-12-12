// B2 (#5106, decisions 7 to 9 of #5100): `$placeholder` (the editor canvas only) and `$inkOn` in a component.
import { describe, expect, it } from 'vitest';
import {
  addTypedAnnotation,
  createDrawingCache,
  createMarking,
  drawingValues,
  type Project,
} from '../../src/model';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { parseComponent } from '../../src/model/components/parseComponent';
import { walk, type TextNode } from '../../src/model/components/scene';
import { referencedFields } from '../../src/model/components/expressions';
import { SPEC_FIELD_RESOURCES_FORMAT_VERSION } from '../../src/model/spec';
import { COMPONENTS, SPEC_ID, componentProject, testCatalog } from './componentFixtures';

const PLACEHOLDER = 'Type here';

function component(textExpr: unknown, formatVersion = 4): Record<string, unknown> {
  return {
    ...(COMPONENTS.text as object),
    formatVersion,
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [{ type: 'text', name: 'label', text: textExpr }],
    },
  };
}

function textsOf(drawing: { root: Parameters<typeof walk>[0] }): string[] {
  return [...walk(drawing.root)]
    .filter((n): n is TextNode => n.type === 'text')
    .map((n) => n.text);
}

/** The project whose `text` type declares a placeholder on `label`, with one `text` marking `M1`/`A1`. */
function scene(): Project {
  let p = componentProject();
  p = {
    ...p,
    specializations: p.specializations.map((s) =>
      s.spec === undefined || s.spec === null
        ? s
        : {
            ...s,
            spec: {
              ...s.spec,
              formatVersion: SPEC_FIELD_RESOURCES_FORMAT_VERSION,
              layers: s.spec.layers.map((layer) => ({
                ...layer,
                annotationTypes: layer.annotationTypes.map((type) =>
                  type.id === 'text'
                    ? {
                        ...type,
                        fields: type.fields.map((f) =>
                          f.key === 'label' ? { ...f, placeholder: PLACEHOLDER } : f,
                        ),
                      }
                    : type,
                ),
              })),
            },
          },
    ),
  };
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 0, y: 0, width: 100, height: 40 },
  });
  return addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LS1',
    type: { specId: SPEC_ID, typeId: 'text' },
  });
}

const typeOf = (p: Project) =>
  p.specializations[0]!.spec!.layers.flatMap((l) => l.annotationTypes).find(
    (t) => t.id === 'text',
  )!;

function drawn(p: Project, placeholders?: boolean): string[] {
  const catalog = testCatalog({
    ...COMPONENTS,
    text: component({ $placeholder: 'label' }),
  });
  const cache = createDrawingCache();
  const drawings =
    placeholders === undefined
      ? cache(p, catalog, approximateMeasurer, 0)
      : cache(
          p,
          catalog,
          approximateMeasurer,
          0,
          undefined,
          undefined,
          undefined,
          placeholders,
        );
  return textsOf(drawings.get('M1')!);
}

describe('drawingValues: placeholders', () => {
  it('gives the field placeholder only with the `placeholders` option', () => {
    const p = scene();
    const a = p.annotations.find((x) => x.id === 'A1')!;
    const on = drawingValues(p, a, typeOf(p), undefined, undefined, {
      placeholders: true,
    });
    expect(Object.values(on.values)).toContain(PLACEHOLDER);
    const off = drawingValues(p, a, typeOf(p));
    expect(Object.values(off.values)).not.toContain(PLACEHOLDER);
  });
});

describe('$placeholder', () => {
  it('draws the placeholder with `placeholders: true`', () => {
    expect(drawn(scene(), true)).toEqual([PLACEHOLDER]);
  });

  it('draws "" without it (export, MCP render, viewer path, layout, previews)', () => {
    expect(drawn(scene())).toEqual(['']);
    expect(drawn(scene(), false)).toEqual(['']);
  });

  it('a field without `placeholder` gives ""', () => {
    const p = scene();
    const catalog = testCatalog({
      ...COMPONENTS,
      text: component({ $placeholder: 'spacing' }),
    });
    expect(
      textsOf(
        createDrawingCache()(
          p,
          catalog,
          approximateMeasurer,
          0,
          undefined,
          undefined,
          undefined,
          true,
        ).get('M1')!,
      ),
    ).toEqual(['']);
  });

  it('composes inside $concat', () => {
    expect(
      parseComponent(component({ $concat: ['> ', { $placeholder: 'label' }] })).ok,
    ).toBe(true);
  });

  it('instantiate with no placeholder values gives ""', () => {
    const parsed = parseComponent(component({ $placeholder: 'label' }));
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const { root } = instantiate(
      parsed.component,
      {},
      { x: 0, y: 0, ...parsed.component.size },
      { measure: approximateMeasurer },
    );
    expect(textsOf({ root })).toEqual(['']);
  });

  it('counts as a citation of the field (a key that is not a field is the usual error)', () => {
    expect([...referencedFields(component({ $placeholder: 'label' }).template)]).toEqual([
      'label',
    ]);
  });
});

describe('the parser', () => {
  it('accepts it in formatVersion 4 only', () => {
    expect(parseComponent(component({ $placeholder: 'label' }, 4)).ok).toBe(true);
    const old = parseComponent(component({ $placeholder: 'label' }, 3));
    expect(old.ok).toBe(false);
    if (!old.ok)
      expect(old.errors.join('\n')).toContain('only allowed with formatVersion 4');
  });

  it('wants a field key and no other key', () => {
    for (const bad of [
      { $placeholder: '' },
      { $placeholder: 3 },
      { $placeholder: 'a', default: 'x' },
    ])
      expect(parseComponent(component(bad)).ok, JSON.stringify(bad)).toBe(false);
  });

  it('$inkOn: valid in a color position, v4 only, with a color expression', () => {
    const withFill = (fill: unknown, v = 4): Record<string, unknown> => ({
      ...component('x', v),
      template: {
        type: 'frame',
        layout: { type: 'none' },
        children: [{ type: 'text', name: 'label', text: 'x', fill }],
      },
    });
    expect(
      parseComponent(withFill({ $inkOn: { $field: 'label', default: '#FFFFFF' } })).ok,
    ).toBe(true);
    expect(parseComponent(withFill({ $inkOn: '#CDE8FF' })).ok).toBe(true);
    const old = parseComponent(withFill({ $inkOn: '#CDE8FF' }, 3));
    expect(old.ok).toBe(false);
    expect(parseComponent(withFill({ $inkOn: '#CDE8FF', extra: 1 })).ok).toBe(false);
    // The inner expression is a plain color, never a gradient.
    expect(parseComponent(withFill({ $inkOn: { type: 'linear', stops: [] } })).ok).toBe(
      false,
    );
    expect(parseComponent(component({ $inkOn: '#CDE8FF' })).ok).toBe(false);
  });
});
