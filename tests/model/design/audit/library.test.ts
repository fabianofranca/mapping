import { describe, expect, it } from 'vitest';
import { approximateMeasurer, buildCatalog, type Catalog } from '../../../../src/model';
import { auditLibrary } from '../../../../src/model/design/audit';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  type ScreenLibrary,
} from '../../../support/screenLibraries';

// The library's own design audit (stage #5441, phase C2, decision 27): each type with a component drawn alone on the
// stock surface, in each of the library's drawing modes, in the cases its preview, examples and code variants give.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;

type Json = Record<string, unknown>;

/** The library's files with the spec edited by `edit` (the components stay as they are). */
function catalogWith(edit: (spec: Json) => void): Catalog {
  const files = libraryFiles(UI).map((file) => {
    if (file.path !== UI.specFile || file.text === undefined) return file;
    const spec = JSON.parse(file.text) as Json;
    edit(spec);
    return { ...file, text: JSON.stringify(spec) };
  });
  return buildCatalog(files, { proofs: false });
}

type SpecType = { id: string } & Json;

function typeOf(spec: Json, id: string): SpecType {
  const layers = spec.layers as { annotationTypes: SpecType[] }[];
  return layers.flatMap((l) => l.annotationTypes).find((t) => t.id === id) as SpecType;
}

const audit = (catalog: Catalog) =>
  auditLibrary({ catalog, measure: approximateMeasurer });

/** The outline token so pale that the border of an outlined field barely shows on the surface. */
const paleOutline = (spec: Json): void => {
  const values = (spec.tokens as { values: Record<string, { $value: Json }> }).values;
  values.outline!.$value = { $axis: 'theme', light: '#EDEDED', dark: '#EDEDED' };
};

/** The caption role shrinks to size 11 (it is 12 today): every example that draws a caption goes below the minimum. */
const smallExample = (spec: Json): void => {
  const values = (spec.tokens as { values: Record<string, { $value: unknown }> }).values;
  values['type-caption']!.$value = 11;
};

describe('auditLibrary', () => {
  it('gives no finding for a clean type and counts the types it drew', () => {
    const out = audit(buildCatalog(libraryFiles(UI), { proofs: false }));
    expect(out.types).toBeGreaterThan(5);
    expect(out.findings.filter((f) => f.type === 'divider')).toEqual([]);
  });

  it('reports an outlined field of low border contrast once, with its cases and modes', () => {
    const out = audit(catalogWith(paleOutline));
    const low = out.findings.filter(
      (f) => f.type === 'text-field' && f.check === 'contrast-parts-low',
    );
    expect(low).toHaveLength(1);
    expect(low[0]).toMatchObject({
      rule: 'color.non-text-contrast',
      severity: 'must',
      cases: ['preview', 'example:Empty', 'example:Filled'],
      modes: ['theme=light'],
    });
    expect(low[0]!.measured).toMatchObject({ part: 'border' });
    expect(low[0]!.hint).not.toBe('');
  });

  it('gives no such finding with the library as it is', () => {
    const out = audit(buildCatalog(libraryFiles(UI), { proofs: false }));
    expect(out.findings.filter((f) => f.type === 'text-field')).toEqual([]);
  });

  it('names each option of the code variants field as a case', () => {
    const out = audit(
      catalogWith((spec) => {
        (spec.tokens as { values: Record<string, { $value: unknown }> }).values[
          'type-caption'
        ]!.$value = 11;
        typeOf(spec, 'text').code = {
          kotlin: {
            symbol: 'Text',
            variants: {
              field: 'role',
              cases: { caption: { symbol: 'Caption' }, body: { symbol: 'Body' } },
            },
          },
        };
        spec.platforms = [{ id: 'kotlin', name: 'Kotlin' }];
      }),
    );
    const small = out.findings.find(
      (f) => f.type === 'text' && f.check === 'text-too-small',
    );
    expect(small?.cases).toContain('variant:caption');
    expect(small?.cases).not.toContain('variant:body');
  });

  it('reports the text an example draws below the minimum size', () => {
    const out = audit(catalogWith(smallExample));
    const small = out.findings.filter((f) => f.check === 'text-too-small');
    expect(small.length).toBeGreaterThan(0);
    expect(small[0]).toMatchObject({ rule: 'typography.min-size' });
    expect(small.every((f) => f.cases.length > 0)).toBe(true);
  });

  it('reports a cause once even when many cases and modes have it', () => {
    const out = audit(catalogWith(smallExample));
    const keys = out.findings.map((f) =>
      JSON.stringify([f.type, f.check, f.rule, f.measured]),
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('gives nothing for a library without a specialization', () => {
    const empty = buildCatalog([], { proofs: false });
    expect(audit(empty)).toEqual({ types: 0, findings: [] });
  });
});
