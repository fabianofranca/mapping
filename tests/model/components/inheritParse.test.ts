// PI2 (decisions 1 and 3 of #3286): `inherit` at the component file root (format 4): field key → provided
// name. Level 1 checks of the parser.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import { validateComponent } from '../../../src/model/components/parseComponent';

const V4 = 'only allowed with formatVersion 4';

function file(extra: Record<string, unknown>, version = 4): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'radio',
    name: 'Radio',
    size: { width: 24, height: 24 },
    template: { type: 'frame', children: [{ type: 'rect' }] },
    ...extra,
  };
}

describe('inherit at the file root (level 1)', () => {
  it('accepts an object from a field key to a provided name, in v4', () => {
    expect(
      validateComponent(file({ inherit: { state: 'state', tone: 'color' } })),
    ).toEqual([]);
    expect(validateComponent(file({ inherit: {} }))).toEqual([]);
  });

  it('a value that is not an object is `inherit: expected an object`', () => {
    for (const bad of ['state', 3, null, true, ['state']])
      expect(validateComponent(file({ inherit: bad }))).toEqual([
        'inherit: expected an object',
      ]);
  });

  it('an empty field key is `inherit: empty field key`', () => {
    expect(validateComponent(file({ inherit: { '': 'state' } }))).toEqual([
      'inherit: empty field key',
    ]);
    expect(validateComponent(file({ inherit: { '  ': 'state' } }))).toEqual([
      'inherit: empty field key',
    ]);
  });

  it('a value that is not non-empty text names the key', () => {
    const message =
      'inherit.state: expected the name of a provided value (non-empty text)';
    for (const bad of ['', '   ', 3, null, true, { $field: 'x' }, ['a']])
      expect(validateComponent(file({ inherit: { state: bad } }))).toEqual([message]);
  });

  it('in v1 to v3 it is only allowed with formatVersion 4, at the root', () => {
    for (const version of [1, 2, 3])
      expect(validateComponent(file({ inherit: { state: 'state' } }, version))).toEqual([
        `inherit: ${V4}`,
      ]);
  });

  it('inside the template it is an unknown key', () => {
    const inFrame = file({
      template: { type: 'frame', inherit: { state: 'state' }, children: [] },
    });
    expect(validateComponent(inFrame)).toEqual([
      'template.inherit: unknown key: inherit',
    ]);
    const inNode = file({
      template: { type: 'frame', children: [{ type: 'rect', inherit: { a: 'b' } }] },
    });
    expect(validateComponent(inNode)).toEqual([
      'template.children[0].inherit: unknown key: inherit',
    ]);
  });
});
