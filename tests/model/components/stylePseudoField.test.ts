// TS4 (#4147, decision 23): the `$style.name` pseudo-field (component formatVersion 4), the way `$container.*` is.
import { describe, expect, it } from 'vitest';
import type { ComponentFile } from '../../../src/model/components/componentFormat';
import {
  isReservedFieldName,
  referencedFields,
} from '../../../src/model/components/expressions';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { parseComponent } from '../../../src/model/components/parseComponent';
import { validateLibrary } from '../../../src/model/library';
import { styleFieldValues } from '../../../src/model/components/style';
import { walk, type TextNode } from '../../../src/model/components/scene';

const V4 = 'only allowed with formatVersion 4';

function component(template: unknown, formatVersion = 4, extra: object = {}): unknown {
  return {
    format: 'mapping-component',
    formatVersion,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 40 },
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

function textOf(file: ComponentFile, style?: { name: string }): string {
  const { root } = instantiate(
    file,
    {},
    { x: 0, y: 0, ...file.size },
    { measure: approximateMeasurer, ...(style === undefined ? {} : { style }) },
  );
  const node = [...walk(root)].find((n) => n.name === 'label') as TextNode | undefined;
  return node?.text ?? '';
}

describe('$style.name', () => {
  it('gives the name of the annotation style', () => {
    expect(textOf(parsed(component(label('$style.name'))), { name: 'Primary' })).toBe(
      'Primary',
    );
  });

  it('is empty without a style (a preview has none)', () => {
    expect(textOf(parsed(component(label('$style.name'))))).toBe('');
  });

  it('styleFieldValues carries the name and nothing without a style', () => {
    expect(styleFieldValues({ name: 'Primary' })).toEqual({ '$style.name': 'Primary' });
    expect(styleFieldValues(undefined)).toEqual({});
  });

  it('is not a field of the type (reserved)', () => {
    expect(isReservedFieldName('$style.name')).toBe(true);
    expect([...referencedFields(label('$style.name'))]).toEqual([]);
  });

  it('is read by the sizing', () => {
    const file = parsed(
      component(label('x'), 4, {
        sizing: {
          width: { $switch: '$style.name', cases: { Wide: 200 }, default: 100 },
        },
      }),
    );
    expect(file.sizing).toBeDefined();
  });
});

describe('the version gate and the shape', () => {
  it('before formatVersion 4 it is refused', () => {
    const result = parseComponent(component(label('$style.name'), 3));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join('\n')).toContain(V4);
  });

  it('another name is `field does not exist`', () => {
    const result = parseComponent(component(label('$style.other')));
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors.join('\n')).toContain('field does not exist: $style.other');
  });
});

describe('the library validator', () => {
  function validate(cited: string): string[] {
    const spec = {
      format: 'mapping-spec',
      formatVersion: 4,
      id: 'sty',
      name: 'Sty',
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
      specPath: 'sty.spec.json',
      files: [
        { path: 'sty.spec.json', text: JSON.stringify(spec) },
        {
          path: 'components/pad.json',
          text: JSON.stringify({ ...(component(label(cited)) as object), id: 'pad' }),
        },
      ],
    });
    return [...result.errors, ...result.warnings].map((i) => `${i.path}: ${i.message}`);
  }

  it('does not report $style.name as an undeclared field', () => {
    const found = validate('$style.name').filter(
      (m) => m.includes('does not declare') || m.includes('does not exist'),
    );
    expect(found).toEqual([]);
  });

  it('reports another $style name through the parser', () => {
    expect(validate('$style.other').join('\n')).toContain('$style.other');
  });
});
