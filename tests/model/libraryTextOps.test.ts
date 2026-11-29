// The library validator with the text operations (TX1 of #3288, decision 8): a field inside an operation
// is a cited field like any other, and `$index` is not a type field.
import { describe, expect, it } from 'vitest';
import { validateLibrary } from '../../src/model/library';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC_PATH = 'pin.spec.json';

const textNode = (expr: unknown): Raw => ({
  type: 'text',
  text: expr,
  font: { size: 10, lineHeight: 12 },
});

function component(children: Raw[]): Raw {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'pin',
    name: 'Pin',
    size: { width: 200, height: 40 },
    template: { type: 'frame', layout: { type: 'row' }, children },
  };
}

function spec(): Raw {
  return {
    format: 'mapping-spec',
    formatVersion: 7,
    id: 'pin',
    name: 'Pin',
    version: 1,
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [
          {
            id: 'pin',
            name: 'Pin',
            component: 'components/pin.json',
            fields: [
              { key: 'code', type: 'string' },
              { key: 'extra', type: 'string' },
            ],
          },
        ],
      },
    ],
  };
}

function validate(children: Raw[]) {
  return validateLibrary({
    specPath: SPEC_PATH,
    files: [
      { path: SPEC_PATH, text: JSON.stringify(spec()) },
      { path: 'components/pin.json', text: JSON.stringify(component(children)) },
    ],
  });
}

describe('validateLibrary with text operations', () => {
  it('an undeclared field inside $length is the usual error, at its path', () => {
    const report = validate([textNode({ $length: { $field: 'missing' } })]);
    expect(report.errors).toContainEqual(
      expect.objectContaining({
        path: 'template.children[0].text.$length.$field',
        message:
          'the drawing uses the field "missing", which the type "pin" does not declare',
      }),
    );
  });

  it('a field read only inside $charAt is not unused', () => {
    const report = validate([
      textNode({ $charAt: [{ $field: 'code' }, 0] }),
      textNode({ $slice: [{ $field: 'extra' }, -2] }),
    ]);
    expect(report.errors).toEqual([]);
    expect(report.warnings.map((w) => w.message).join('\n')).not.toContain('is not used');
  });

  it('$index inside a repeat template is not a field of the type', () => {
    const report = validate([
      {
        type: 'repeat',
        count: 4,
        template: {
          type: 'frame',
          layout: { type: 'row' },
          children: [textNode({ $charAt: [{ $field: 'code' }, { $field: '$index' }] })],
        },
      },
    ]);
    expect(report.errors).toEqual([]);
  });
});
