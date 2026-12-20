// Stage #5319, A4 (decision 15): the 15 primitive color fields of the Material 3 (Compose) library take a free color.
// Each one gains the last option `custom` and a `<key>Custom` field (`color`, shown only with `custom`); the component
// draws it in light and dark; the code writes `Color(0xFFRRGGBB)` through `{hex}`, once, and `primary` writes the role.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  codeBlueprint,
  type Project,
} from '../../src/model';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { catalog, spec } from '../support/material3Adoption';
import { drawIn, files, text, typeOf } from '../support/material3Library';
import { emptyProject } from './fixtures';

/** The 15 fields: type id → field keys. Those the component draws are in `DRAWN`. */
const FIELDS: Record<string, readonly string[]> = {
  text: ['color'],
  icon: ['tint'],
  surface: ['color', 'contentColor', 'borderColor'],
  box: ['background'],
  row: ['background'],
  column: ['background'],
  divider: ['color'],
  'progress-indicator': ['color', 'trackColor'],
  card: ['containerColor', 'contentColor'],
  badge: ['containerColor', 'contentColor'],
};
const ALL = Object.entries(FIELDS).flatMap(([id, keys]) =>
  keys.map((key) => ({ id, key })),
);
/** The fields the component template reads with a `$switch` today (the rest are written only in the code). */
const DRAWN = new Set([
  'text.color',
  'icon.tint',
  'surface.color',
  'surface.borderColor',
  'box.background',
  'row.background',
  'column.background',
  'divider.color',
  'progress-indicator.trackColor',
  'progress-indicator.color',
]);
const HEX = '#1E88E5';

const entries = buildCatalog(files);

describe('the 15 primitive color fields take a free color (decision 15)', () => {
  it('there are 15 fields', () => expect(ALL).toHaveLength(15));

  it.each(ALL)(
    '$id.$key: `custom` is the last option and `$keyCustom` follows it',
    ({ id, key }) => {
      const fields = typeOf(id).fields;
      const i = fields.findIndex((f) => f.key === key);
      const field = fields[i]!;
      if (field.type !== 'enum') throw new Error(`${id}.${key} is not an enum`);
      expect(field.options.at(-1)).toBe('custom');
      expect(field.options.filter((o) => o === 'custom')).toHaveLength(1);
      const custom = fields[i + 1]!;
      expect(custom.key).toBe(`${key}Custom`);
      expect(custom.type).toBe('color');
      expect(custom.visibleWhen).toEqual({ [key]: 'custom' });
    },
  );

  it.each(ALL)(
    '$id.$key: the code translates `custom` to null and formats the hex',
    ({ id, key }) => {
      const compose = typeOf(id).code?.compose;
      const parameter = compose?.params?.[key];
      if (parameter === undefined) {
        // A color written through a `Modifier`: the notes say how to write the custom one.
        expect(compose?.notes, `${id} notes`).toMatch(/Color\(0xFF/);
        return;
      }
      expect(compose?.values?.[key]?.custom, `${id}.${key} values`).toBeNull();
      expect(compose?.params?.[`${key}Custom`], `${id}.${key}Custom param`).toBe(
        parameter,
      );
      expect(compose?.formats?.[`${key}Custom`]).toBe('Color(0xFF{hex})');
    },
  );

  it.each([...DRAWN].map((k) => k.split('.') as [string, string]))(
    '%s.%s: drawn as the free color in light and dark; primary does not draw it',
    (id, key) => {
      const entry = findEntry(entries, id)!;
      for (const mode of ['light', 'dark'] as const) {
        const values =
          id === 'progress-indicator'
            ? { progress: 0.5 }
            : id === 'text'
              ? { text: 'Hello' }
              : id === 'surface'
                ? { borderWidth: 2 }
                : {};
        const custom = drawIn(
          entries,
          entry,
          { ...values, [key]: 'custom', [`${key}Custom`]: HEX },
          mode,
        );
        expect(
          JSON.stringify(custom.root).toLowerCase(),
          `${id}.${key} ${mode}`,
        ).toContain(HEX.toLowerCase());
        const primary = drawIn(
          entries,
          entry,
          { ...values, [key]: 'primary', [`${key}Custom`]: HEX },
          mode,
        );
        expect(JSON.stringify(primary.root).toLowerCase()).not.toContain(
          HEX.toLowerCase(),
        );
      }
    },
  );

  it('the components read the field through a `custom` case', () => {
    for (const k of DRAWN) {
      const [id, key] = k.split('.') as [string, string];
      const body = text(`components/${id}.json`);
      expect(body, k).toContain(`"$field": "${key}Custom"`);
    }
  });
});

describe('get_code_hints writes the free color', () => {
  const base = (): Project => {
    let n = 0;
    const p = applySpecialization(emptyProject(), spec, {
      newId: () => `FC${++n}`,
      packageSpecName: 'material3-compose.spec.json',
    });
    return addContainer(p, {
      id: 'I1',
      file: null,
      width: 360,
      height: 800,
    } as never);
  };
  const hints = (id: string, values: Record<string, string>) => {
    const p = addComponentMarking(
      base(),
      catalog,
      {
        markingId: 'M1',
        annotationId: 'A1',
        containerId: 'I1',
        parentId: null,
        specId: spec.id,
        typeId: id,
        rect: { x: 0, y: 0, width: 120, height: 40 },
        values,
      },
      approximateMeasurer,
    );
    return codeBlueprint(p, 'M1', 'compose').root.annotations[0]!.params;
  };

  it('text: color custom gives one argument, Color(0xFF1E88E5)', () => {
    const params = hints('text', {
      text: 'Hi',
      color: 'custom',
      colorCustom: HEX,
    }).filter((a) => a.name === 'color');
    expect(params.map((a) => a.value)).toEqual(['Color(0xFF1E88E5)']);
  });

  it('text: back to primary gives the role, even with the hex still stored', () => {
    const params = hints('text', {
      text: 'Hi',
      color: 'primary',
      colorCustom: HEX,
    }).filter((a) => a.name === 'color');
    expect(params.map((a) => a.value)).toEqual(['MaterialTheme.colorScheme.primary']);
  });

  it('surface: the three fields each write their own argument', () => {
    const params = hints('surface', {
      color: 'custom',
      colorCustom: HEX,
      borderColor: 'custom',
      borderColorCustom: '#112233',
    });
    const by = (name: string) =>
      params.filter((a) => a.name === name).map((a) => a.value);
    expect(by('color')).toEqual(['Color(0xFF1E88E5)']);
    const border = params.find((a) => a.name === 'border')?.args ?? [];
    expect(border.map((a) => a.value)).toEqual(['Color(0xFF112233)']);
  });
});
