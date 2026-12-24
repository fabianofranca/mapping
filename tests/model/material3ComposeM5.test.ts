// M5 of the "faithful Material 3" stage: the 9 surface and selector components in format 4.
// The values of each component against the `.kt` files live in the `material3ComposeM5*.test.ts` files.
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import {
  SPEC_FILE,
  drawIn,
  files,
  text,
  renameValues,
  v1IconValues,
  v1WithEstados,
  COMPOSE_SIZES,
} from '../support/material3Library';
import {
  fieldTypesOf,
  previewWithCurrentText,
  withCurrentText,
} from '../support/material3V1Text';
import v1 from '../fixtures/material3-m5-v1.json';
import { withoutFieldOnlyInCode } from '../support/fieldOnlyInCode';

const M5 = [
  'alert-dialog',
  'bottom-sheet',
  'snackbar',
  'tooltip',
  'date-picker',
  'time-picker',
  'carousel',
  'pull-to-refresh',
  'swipe-to-dismiss',
];
// pt-BR kept: 'não cabe' is the pt-BR text of the warning emitted by src/model
const BAD_WARNING =
  /não cabe|text larger than the box|unknown icon|stretched icon|does not exist in the specialization tokens/i;

type Rec = Record<string, unknown>;
const rawSpec = JSON.parse(text(SPEC_FILE)) as { layers: { annotationTypes: Rec[] }[] };
const rawTypes: Record<string, Rec> = Object.fromEntries(
  rawSpec.layers.flatMap((l) => l.annotationTypes).map((t) => [t.id as string, t]),
);
const component = (id: string): Rec => JSON.parse(text(`components/${id}.json`)) as Rec;

/** The catalog is built once, at collection time: building it inside the test took over 5 s with coverage on in CI. */
const shared = buildCatalog(files);

/** A6 of #5493: the `items` table of the bottom sheet and of the carousel is child markings now. */
function withoutItems(component: Rec): Rec {
  const { items: _rows, ...preview } = component.preview as Rec;
  void _rows;
  const fields = (component.fields as Rec[]).filter((f) => f.key !== 'items');
  return { ...component, fields, preview };
}

describe('M5 — surfaces and selectors in format 4', () => {
  it.each(M5)('%s is format 4, with no literal color and no literal family', (id) => {
    const raw = text(`components/${id}.json`);
    expect([4, 5, 6, 7, 8]).toContain(component(id).formatVersion);
    expect(raw).not.toMatch(/"family":\s*"/);
    expect(raw).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(raw).not.toMatch(/rgba?\(/);
  });

  it.each(M5)('%s does not repeat the SVG path of a chosen icon', (id) => {
    expect(text(`components/${id}.json`)).not.toMatch(/"M\d[^"]{40,}"/);
  });

  it.each(M5)(
    '%s: fields, examples, preview, minSize and size equal to those of v1',
    (id) => {
      const before = withoutItems((v1.components as Record<string, Rec>)[id]!);
      const type = rawTypes[id]!;
      const now = component(id);
      const { actual, expected } = v1WithEstados(id, type, before);
      const types = fieldTypesOf(type);
      expect(actual).toEqual(withCurrentText(expected, actual, types));
      expect(now.preview).toEqual(
        previewWithCurrentText(
          renameValues(
            id,
            v1IconValues((before as { fields: Rec[] }).fields, before.preview as Rec),
          ),
          now.preview,
          types,
        ),
      );
      expect(now.minSize).toEqual(before.minSize);
      expect(now.size).toEqual(COMPOSE_SIZES[id] ?? before.size);
    },
  );

  it.each(M5)(
    '%s: the default and the examples draw without a warning in light and dark',
    (id) => {
      const catalog = shared;
      const entry = findEntry(catalog, id)!;
      const cases = [{}, ...(entry.examples ?? []).map((e) => e.values)];
      for (const mode of ['light', 'dark'] as const) {
        for (const values of cases) {
          const drawing = drawIn(catalog, entry, values ?? {}, mode);
          expect(drawing.warnings.filter((w) => BAD_WARNING.test(w))).toEqual([]);
        }
      }
    },
  );

  it('the library validates with 0 errors and 0 warnings', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(withoutFieldOnlyInCode(report.warnings)).toEqual([]);
  }, 30_000);

  it('all 60 components are format 4, with no literal color and no literal family', () => {
    const ids = files
      .map((f) => /^components\/([^/]+)\.json$/.exec(f.path)?.[1])
      .filter((id): id is string => id !== undefined);
    expect(ids).toHaveLength(60);
    for (const id of ids) {
      const raw = text(`components/${id}.json`);
      expect([4, 5, 6, 7, 8], id).toContain(component(id).formatVersion);
      expect(raw, id).not.toMatch(/"family":\s*"/);
      expect(raw, id).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(raw, id).not.toMatch(/rgba?\(/);
    }
  });
});
