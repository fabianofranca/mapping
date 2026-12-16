// C1 (#5334, decisions 6 and 22 of #4002): `fill` is a base key of every node, but a `text` node draws with
// `color`; the key is accepted and does nothing, so level 1 warns at `<node>.fill`.
import { describe, expect, it } from 'vitest';
import { parseComponent } from '../../../src/model/components/parseComponent';

const component = (child: Record<string, unknown>) => ({
  format: 'mapping-component',
  formatVersion: 4,
  id: 'c',
  name: 'c',
  size: { width: 100, height: 40 },
  template: { type: 'frame', fill: '#EEEEEE', children: [child] },
});

const warningsOf = (child: Record<string, unknown>) => {
  const result = parseComponent(component(child));
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.warnings;
};

describe('fill on a text node', () => {
  it('warns at <node>.fill and stays valid', () => {
    expect(warningsOf({ type: 'text', text: 'a', fill: '#FF0000' })).toEqual([
      {
        path: 'template.children[0].fill',
        message: '`fill` does nothing on a text node; the text color is `color`',
        code: 'component.textFillIgnored',
      },
    ]);
  });

  it('color on a text node, and fill on a frame, give nothing', () => {
    expect(warningsOf({ type: 'text', text: 'a', color: '#FF0000' })).toEqual([]);
    expect(warningsOf({ type: 'frame', fill: '#FF0000', children: [] })).toEqual([]);
  });
});
