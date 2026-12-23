// LA4 (#3177, stage #1905, decision 11): the `sizing` of the 22 Material 3 types with the Width/Height option follows
// the option: `wrap` hugs the content (or keeps the type's size), `fillMaxWidth`/`fillMaxHeight` fill and `fixed` lands on the
// `fixedWidth`/`fixedHeight` number field, which the edge handles write (#3136, decision 15). The 28 other types
// keep their `sizing` (decision 20).
import { describe, expect, it } from 'vitest';
import { sizeFieldsOf } from '../../src/model';
import { measureComponent } from '../../src/model/components/instantiate';
import { defaultValues } from '../../src/model/libraryDrawing';
import type { FieldValues } from '../../src/model/components/componentFormat';
import {
  resolveSizing,
  resolveSizingFields,
  type SizingAxis,
} from '../../src/model/components/sizing';
import { base, catalog, component, put } from '../support/material3Adoption';
import { catalog as fitted, entryOf } from '../support/material3Fitted';
import { files, instantiateOptions } from '../support/material3Library';
import otherSizing from '../fixtures/material3-other-sizing.json';

type Spec = number | string;

/** The 22 types and the axes that carry the option (`slider` has the width only). */
const BOTH: readonly SizingAxis[] = ['width', 'height'];
const TYPES: Record<string, readonly SizingAxis[]> = {
  scaffold: BOTH,
  surface: BOTH,
  box: BOTH,
  row: BOTH,
  column: BOTH,
  'lazy-column': BOTH,
  'lazy-row': BOTH,
  'lazy-vertical-grid': BOTH,
  'flow-row': BOTH,
  spacer: BOTH,
  'horizontal-pager': BOTH,
  text: BOTH,
  image: BOTH,
  button: BOTH,
  'text-field': BOTH,
  card: BOTH,
  slider: ['width'],
  'search-bar': BOTH,
  'secure-text-field': BOTH,
  carousel: BOTH,
  'pull-to-refresh': BOTH,
  'swipe-to-dismiss': BOTH,
};

/** The option's default per axis: `fillMax*` for these, `fixed` for `spacer`, `wrap` for the rest. */
const DEFAULT: Record<string, Partial<Record<SizingAxis, string>>> = {
  scaffold: { width: 'fillMaxWidth', height: 'fillMaxHeight' },
  'lazy-column': { width: 'fillMaxWidth', height: 'fillMaxHeight' },
  slider: { width: 'fillMaxWidth' },
  spacer: { width: 'fixed', height: 'fixed' },
};
const defaultOf = (id: string, axis: SizingAxis): string => DEFAULT[id]?.[axis] ?? 'wrap';

/** `wrap`'s content size (`W`) on an axis when it is not `hug`: the type's own number (decision 11). */
const WRAP: Record<string, Partial<Record<SizingAxis, Spec>>> = {
  spacer: { width: 96, height: 24 },
  image: { width: 160, height: 120 },
  // A6 (#5565): the carousel keeps its own width too: hugging its item children never converged.
  carousel: { width: 360, height: 205 },
  'swipe-to-dismiss': { height: 72 },
  // Compose's pager takes the available width also when it wraps (#5569).
  'horizontal-pager': { width: 'fill' },
  'search-bar': { height: 64 },
  // C3 of #5493: the text fields hug their content (the supporting text wraps and grows them) and wrap it at their width.
  'text-field': { width: 'min-content' },
  'secure-text-field': { width: 'min-content' },
};
const wrapOf = (id: string, axis: SizingAxis): Spec => WRAP[id]?.[axis] ?? 'hug';

/** The values that pick one `style` branch (the `sizing` of these reads it), the plain one. */
const STYLE: Record<string, FieldValues> = {
  'text-field': { composable: 'TextField' },
  'secure-text-field': { composable: 'SecureTextField' },
  'search-bar': { composable: 'SearchBar' },
};
const fixedKey = (axis: SizingAxis) => (axis === 'width' ? 'fixedWidth' : 'fixedHeight');
/** The fill option's name per axis (`fillMaxWidth` / `fillMaxHeight`). */
const fillKey = (axis: SizingAxis) =>
  axis === 'width' ? 'fillMaxWidth' : 'fillMaxHeight';
const sized = (id: string, values: FieldValues, axis: SizingAxis): Spec =>
  resolveSizing(entryOf(id).component!, { ...STYLE[id], ...values })[axis].spec as Spec;
const fieldsOf = (id: string, values: FieldValues) =>
  resolveSizingFields(entryOf(id).component!, { ...STYLE[id], ...values });

const cases = Object.entries(TYPES).flatMap(([id, axes]) =>
  axes.map((axis) => [id, axis] as const),
);

describe('the 22 types: the sizing follows the Width/Height option (decision 11)', () => {
  it('covers the 43 axes', () => expect(cases).toHaveLength(43));

  describe.each(cases)('%s %s', (id, axis) => {
    it('wrap hugs the content (or keeps the type size)', () => {
      expect(sized(id, { [axis]: 'wrap' }, axis)).toBe(wrapOf(id, axis));
    });

    it('fillMax draws as fill-max (spec fill, flag fillMax)', () => {
      const values = { ...STYLE[id], [axis]: fillKey(axis) };
      const resolved = resolveSizing(entryOf(id).component!, values)[axis];
      expect(resolved.spec).toBe('fill');
      expect(resolved.fillMax).toBe(true);
    });

    it('fixed reads its number field, and only then the axis has a field', () => {
      expect(sized(id, { [axis]: 'fixed', [fixedKey(axis)]: 120 }, axis)).toBe(120);
      expect(fieldsOf(id, { [axis]: 'fixed' })[axis]).toBe(fixedKey(axis));
      for (const other of ['wrap', fillKey(axis)])
        expect(fieldsOf(id, { [axis]: other })[axis]).toBeUndefined();
    });

    it('with no value takes the case of the option default', () => {
      const def = defaultOf(id, axis);
      const withDefault = (): FieldValues => ({ [axis]: def, [fixedKey(axis)]: 77 });
      expect(sized(id, { [fixedKey(axis)]: 77 }, axis)).toBe(
        sized(id, withDefault(), axis),
      );
    });

    it('an empty fixed field keeps the type size until the first layout writes it', () => {
      const size = entryOf(id).component!.size[axis];
      expect(sized(id, { [axis]: 'fixed' }, axis)).toBe(size);
    });
  });

  it('slider: the height has no option and stays 48', () => {
    expect(component('slider').sizing).toMatchObject({ height: 48 });
    expect(fieldsOf('slider', { width: 'fixed' })).toEqual({ width: 'fixedWidth' });
  });

  it('search-bar: docked keeps its 360 width on wrap', () => {
    expect(
      sized('search-bar', { composable: 'DockedSearchBar', width: 'wrap' }, 'width'),
    ).toBe(360);
    expect(sized('search-bar', { composable: 'SearchBar', width: 'wrap' }, 'width')).toBe(
      'hug',
    );
  });

  it.each([
    [{ composable: 'SecureTextField' }, 56],
    [{ composable: 'SecureTextField', supportingText: 'Help' }, 76],
    [{ composable: 'OutlinedSecureTextField' }, 64],
    [{ composable: 'OutlinedSecureTextField', supportingText: 'Help' }, 84],
  ])('text-field and secure-text-field: the wrap height by style %j is %i', (v, h) => {
    // the same two styles of each field, named by its own function
    for (const [id, values] of [
      ['text-field', { ...v, composable: v.composable.replace('Secure', '') }],
      ['secure-text-field', v],
    ] as const) {
      const measured = measureComponent(
        entryOf(id).component!,
        { ...defaultValues(entryOf(id).type), ...values } as never,
        { width: 280, height: null },
        instantiateOptions(fitted, 'light'),
      );
      expect(measured.height).toBe(h);
    }
  });

  it('box: the height no longer reads the option by itself (`fixed` is the field, not `fillMaxHeight`)', () => {
    expect(sized('box', { height: 'fixed', fixedHeight: 90 }, 'height')).toBe(90);
  });
});

describe('the marking on the project', () => {
  const draw = (
    typeId: string,
    values: Record<string, string | number>,
  ): ReturnType<typeof put> =>
    put(base(), {
      markingId: 'M1',
      typeId,
      rect: { x: 10, y: 10, width: 120, height: 60 },
      values,
    });

  it('a fixed text resizes in width (the edge writes fixedWidth); a wrap one does not', () => {
    expect(
      sizeFieldsOf(draw('text', { text: 'Hi', width: 'fixed' }), catalog, 'M1'),
    ).toEqual({
      width: 'fixedWidth',
    });
    expect(
      sizeFieldsOf(draw('text', { text: 'Hi', width: 'wrap' }), catalog, 'M1'),
    ).toEqual({});
  });

  it('both axes fixed resize on both', () => {
    expect(
      sizeFieldsOf(draw('box', { width: 'fixed', height: 'fixed' }), catalog, 'M1'),
    ).toEqual({ width: 'fixedWidth', height: 'fixedHeight' });
  });

  it('a new spacer (fixed by default) gets 96 and 24 on the first layout', () => {
    const p = put(base(), { markingId: 'S1', typeId: 'spacer' });
    const values = p.annotations.find((a) => a.id === 'A_S1')!.values!;
    expect([values.fixedWidth, values.fixedHeight]).toEqual([96, 24]);
  });

  it('a fixed marking with an empty field takes its current size into the field', () => {
    const p = draw('box', { width: 'fixed', height: 'fixed' });
    const values = p.annotations.find((a) => a.id === 'A_M1')!.values!;
    expect(values.fixedWidth).toBeGreaterThan(0);
    expect(values.fixedHeight).toBeGreaterThan(0);
  });
});

describe('the 28 other types keep their sizing (decision 20)', () => {
  it('has the 28 types of the base', () => {
    expect(Object.keys(otherSizing)).toHaveLength(28);
    expect(Object.keys(otherSizing).every((id) => !(id in TYPES))).toBe(true);
  });

  // A5 of #5493: the tabs row grows with its tabs, and the exposed menu takes the width of its anchor.
  const REDRAWN: Record<string, unknown> = {
    tabs: { width: 'fill', height: 'hug' },
    // #5493: the generated Checkbox is the 48 touch target, not the container's width.
    checkbox: { width: 'hug', height: 48 },
    // C3 of #5493: the horizontal time picker is wider.
    'time-picker': {
      width: {
        $if: {
          $and: [
            { $eq: ['layoutType', 'Horizontal'] },
            { $not: { $eq: ['composable', 'TimeInput'] } },
          ],
        },
        then: 556,
        else: 328,
      },
      height: 'hug',
    },
  };

  it.each(Object.entries(otherSizing))('%s', (id, sizing) => {
    const file = files.find((f) => f.path === `components/${id}.json`)!;
    const found = (JSON.parse(file.text!) as { sizing?: unknown }).sizing ?? '__none__';
    // B2 of #5493: the dropdown menu's `style` field is `composable`, and `exposed` is `ExposedDropdownMenu`.
    const renamed = JSON.parse(
      JSON.stringify(sizing)
        .replace('"style","exposed"', '"composable","ExposedDropdownMenu"')
        // B3 of #5493: the progress indicator's `shape` and the top app bar's `style` are `composable` too.
        .replaceAll('"shape","linear"', '"composable","LinearProgressIndicator"')
        .replace('"$switch":"style"', '"$switch":"composable"')
        .replace('"small":', '"TopAppBar":')
        .replace('"center":', '"CenterAlignedTopAppBar":')
        .replace('"medium":', '"MediumTopAppBar":')
        .replace('"large":', '"LargeTopAppBar":'),
    ) as unknown;
    if (id === 'dropdown-menu') {
      expect(found).toMatchObject({ width: { else: 'hug' } });
      expect(JSON.stringify(found)).toContain('$anchor.width');
      return;
    }
    expect(found).toEqual(REDRAWN[id] ?? renamed);
  });
});
