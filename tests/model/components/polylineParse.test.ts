// Format 4, stage #3436 (CL3): the `polyline` node (a line and an area drawn from the rows of a `table` field).
// The parser accepts and refuses exactly as decision 9 says.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';

type Raw = Record<string, unknown>;

const V4 = 'only allowed with formatVersion 4';
const AT = 'template.children[0]';

function file(template: unknown, version = 4): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 200, height: 100 },
    template,
  };
}

const line = (extra: Raw = {}): Raw => ({
  type: 'polyline',
  field: 'rows',
  y: { $field: 'sales' },
  ...extra,
});

const root = (child: Raw): Raw => ({
  type: 'frame',
  layout: { type: 'none' },
  children: [child],
});

const errorsOf = (child: Raw, version = 4): string[] =>
  validateComponent(file(root(child), version));

describe('polyline: what the parser accepts', () => {
  it('accepts `field` and `y` alone', () => {
    expect(errorsOf(line())).toEqual([]);
    expect(parseComponent(file(root(line()))).ok).toBe(true);
  });

  it('accepts every key of decision 9', () => {
    const full = line({
      name: 'Sales',
      visible: true,
      opacity: 0.5,
      rotation: 3,
      scale: 1.1,
      blendMode: 'multiply',
      overlay: false,
      x: { $field: 'day' },
      xMin: 0,
      xMax: { $field: 'last' },
      yMin: { $field: 'floor' },
      yMax: 100,
      curve: 'linear',
      mirror: { $field: 'flip' },
      width: 'fill',
      height: 80,
      minWidth: 10,
      maxHeight: 200,
      fill: '#cce',
      stroke: { color: '#00f', width: 2, dash: [4, 2], cap: 'round', join: 'round' },
      shadow: { color: '#0003', x: 0, y: 2, blur: 4 },
      direction: 'rtl',
      anchors: { left: 4 },
    });
    expect(errorsOf(full)).toEqual([]);
  });

  it('accepts `curve` as an expression', () => {
    expect(errorsOf(line({ curve: { $field: 'shape' } }))).toEqual([]);
  });

  it('accepts a size of px, `fill` and a percentage, and `$index` and operations in `x` and `y`', () => {
    expect(errorsOf(line({ width: 120, height: '50%' }))).toEqual([]);
    const indexed = line({
      x: { $mul: [{ $field: '$index' }, 10] },
      y: { $add: [{ $field: 'sales' }, { $field: '$index' }] },
    });
    expect(errorsOf(indexed)).toEqual([]);
  });

  it('accepts a polyline in a frame inside the root', () => {
    const inner = { type: 'frame', width: 50, height: 20, children: [line()] };
    expect(errorsOf(inner)).toEqual([]);
  });
});

describe('polyline: what the parser refuses', () => {
  it('requires `field` and `y`', () => {
    expect(errorsOf({ type: 'polyline', y: { $field: 'a' } })).toEqual([
      `${AT}.field: required field`,
    ]);
    expect(errorsOf({ type: 'polyline', field: 'rows' })).toEqual([
      `${AT}.y: required field`,
    ]);
    expect(errorsOf({ type: 'polyline' })).toEqual([
      `${AT}.field: required field`,
      `${AT}.y: required field`,
    ]);
  });

  it('wants a literal text in `field`', () => {
    expect(errorsOf(line({ field: 5 }))).toEqual([`${AT}.field: expected text`]);
    expect(errorsOf(line({ field: { $field: 'which' } }))).toEqual([
      `${AT}.field: expected text`,
    ]);
  });

  it('wants numbers or number expressions in `x`, `y` and the bounds', () => {
    for (const key of ['x', 'y', 'xMin', 'xMax', 'yMin', 'yMax']) {
      const errors = errorsOf(line({ [key]: 'text' }));
      expect(errors).toEqual([`${AT}.${key}: expected a number`]);
    }
  });

  it('refuses `hug` and the intrinsic measures: the layout does not depend on the data', () => {
    for (const key of ['width', 'height'])
      expect(errorsOf(line({ [key]: 'hug' }))).toEqual([
        `${AT}.${key}: the polyline node does not accept hug: the layout does not depend on the data`,
      ]);
    expect(errorsOf(line({ width: 'min-content' }))).toEqual([
      `${AT}.width: the polyline node does not accept min-content or max-content: the layout does not depend on the data`,
    ]);
    expect(errorsOf(line({ height: 'max-content' }))).toEqual([
      `${AT}.height: the polyline node does not accept min-content or max-content: the layout does not depend on the data`,
    ]);
  });

  it('is accepted inside a repeat, at any level (stage #4134, A2)', () => {
    const repeat = {
      type: 'repeat',
      field: 'series',
      template: { type: 'frame', children: [line()] },
    };
    expect(errorsOf(repeat)).toEqual([]);
    const outer = {
      type: 'repeat',
      field: 'charts',
      template: { type: 'frame', children: [repeat] },
    };
    expect(errorsOf(outer)).toEqual([]);
  });

  it('still refuses a `slot` inside a repeat', () => {
    const repeat = {
      type: 'repeat',
      field: 'series',
      template: { type: 'frame', children: [{ type: 'slot' }, line()] },
    };
    expect(errorsOf(repeat)).toEqual([
      `${AT}.template.children[0].type: slot is not allowed inside a repeat`,
    ]);
  });

  it('accepts `range` as the literal `own` or `shared`', () => {
    expect(errorsOf(line({ range: 'own' }))).toEqual([]);
    expect(errorsOf(line({ range: 'shared' }))).toEqual([]);
  });

  it('refuses another `range` literal and an expression', () => {
    expect(errorsOf(line({ range: 'both' }))).toEqual([
      `${AT}.range: expected one of: own, shared`,
    ]);
    expect(errorsOf(line({ range: { $field: 'mode' } }))).toEqual([
      `${AT}.range: expected one of: own, shared`,
    ]);
  });

  it('has no `cornerRadius`', () => {
    expect(errorsOf(line({ cornerRadius: 4 }))).toEqual([
      `${AT}.cornerRadius: unknown key: cornerRadius`,
    ]);
  });

  it('refuses the stroke keys the `path` node refuses', () => {
    const stroke = (extra: Raw): Raw => ({ color: '#000', ...extra });
    expect(errorsOf(line({ stroke: stroke({ sides: ['top'] }) }))).toEqual([
      `${AT}.stroke.sides: only valid in frame and rect (this is polyline)`,
    ]);
    expect(errorsOf(line({ stroke: stroke({ offset: 2 }) }))).toEqual([
      `${AT}.stroke.offset: only valid in frame, rect and ellipse (this is polyline)`,
    ]);
    expect(errorsOf(line({ stroke: stroke({ gap: { node: 'x' } }) }))).toContain(
      `${AT}.stroke.gap: only valid in frame and rect (this is polyline)`,
    );
    expect(errorsOf(line({ stroke: stroke({ cornerRadius: 2 }) }))).toEqual([
      `${AT}.stroke.cornerRadius: only valid in frame and rect (this is polyline)`,
    ]);
  });

  it('refuses the keys of other nodes', () => {
    expect(errorsOf(line({ d: 'M0 0' }))).toEqual([`${AT}.d: unknown key: d`]);
    expect(errorsOf(line({ clipPath: { d: 'M0 0', viewBox: [1, 1] } }))).toEqual([
      `${AT}.clipPath: unknown key: clipPath`,
    ]);
    expect(errorsOf(line({ children: [] }))).toEqual([
      `${AT}.children: only nodes of type frame accept children (this is polyline)`,
    ]);
  });

  it('accepts `linear` and `smooth` as `curve`, and nothing else', () => {
    expect(errorsOf(line({ curve: 'smooth' }))).toEqual([]);
    expect(errorsOf(line({ curve: 'linear' }))).toEqual([]);
    expect(errorsOf(line({ curve: 'step' }))).toEqual([
      `${AT}.curve: expected one of: linear, smooth`,
    ]);
    expect(
      errorsOf(
        line({ curve: { $if: { $field: 'on' }, then: 'smooth', else: 'linear' } }),
      ),
    ).toEqual([]);
  });

  it('is only allowed with formatVersion 4, at the node `type`', () => {
    for (const version of [1, 2, 3])
      expect(errorsOf(line(), version)).toEqual([`${AT}.type: ${V4}`]);
  });
});

describe('polyline: `$index` and the row scope', () => {
  it('accepts `$index` in `x` and in `y`, also inside `$if` and `$switch`', () => {
    const asX = line({ x: { $field: '$index' } });
    expect(errorsOf(asX)).toEqual([]);
    const asY = line({
      y: { $if: { $gt: [{ $field: '$index' }, 2] }, then: 1, else: 0 },
    });
    expect(errorsOf(asY)).toEqual([]);
  });

  it('refuses `$index` in the bounds, the `fill` and the sizes (the instance scope)', () => {
    const issue = '$index is only valid inside a repeat';
    expect(errorsOf(line({ xMin: { $field: '$index' } }))).toEqual([
      `${AT}.xMin.$field: ${issue}`,
    ]);
    expect(errorsOf(line({ yMax: { $field: '$index' } }))).toEqual([
      `${AT}.yMax.$field: ${issue}`,
    ]);
    expect(errorsOf(line({ opacity: { $field: '$index' } }))).toEqual([
      `${AT}.opacity.$field: ${issue}`,
    ]);
  });

  it('does not leak the row scope to the next node', () => {
    const sibling = { type: 'rect', width: 5, height: 5, opacity: { $field: '$index' } };
    const tree = {
      type: 'frame',
      layout: { type: 'none' },
      children: [line({ x: { $field: '$index' } }), sibling],
    };
    expect(validateComponent(file(tree))).toEqual([
      'template.children[1].opacity.$field: $index is only valid inside a repeat',
    ]);
  });
});
