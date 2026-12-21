// A5 (#5545, decision 23 of #5491): `alignLines` (the cross leftover between the flow lines of a `wrap`) and
// `reverseLines` (the order of a grid's flow lines), from `formatVersion` 5.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { validateComponent } from '../../../src/model/components/parseComponent';
import { absoluteBoxes, walk, type SceneNode } from '../../../src/model/components/scene';
import { stackLinesAligned } from '../../../src/model/components/wrapLines';

type Json = Record<string, unknown>;

const file = (template: Json, formatVersion = 5): Json => ({
  format: COMPONENT_FORMAT,
  formatVersion,
  id: 'c',
  name: 'C',
  size: { width: 320, height: 200 },
  template,
});

const rect = (name: string, w = 100, h = 20): Json => ({
  type: 'rect',
  name,
  width: w,
  height: h,
});

const kids = (n: number, w = 100, h = 20): Json[] =>
  Array.from({ length: n }, (_, i) => rect(`k${i}`, w, h));

const host = (layout: Json, children: Json[]): Json => ({
  type: 'frame',
  name: 'host',
  width: 'fill',
  height: 'fill',
  layout,
  children,
});

function build(template: Json, formatVersion = 5) {
  const result = instantiate(
    file(template, formatVersion) as never,
    {},
    {
      x: 0,
      y: 0,
      width: 320,
      height: 200,
    },
    { measure: approximateMeasurer },
  );
  const boxes = absoluteBoxes(result.root);
  const nodes = [...walk(result.root)];
  const at = (name: string) => {
    const node = nodes.find((n) => n.name === name) as SceneNode;
    const b = boxes.get(node.id) ?? { x: 0, y: 0 };
    return { x: b.x, y: b.y, width: node.width, height: node.height };
  };
  return { ...result, at };
}

describe('stackLinesAligned', () => {
  it('spreads the leftover like justify: center, end, space-between', () => {
    const lines = (align: 'center' | 'end' | 'space-between') =>
      stackLinesAligned([20, 20], 4, false, { align, content: 100 }).tops;
    expect(lines('center')).toEqual([28, 52]);
    expect(lines('end')).toEqual([56, 80]);
    expect(lines('space-between')).toEqual([0, 80]);
  });

  it('with no known content, or no align, it is stackLines', () => {
    expect(
      stackLinesAligned([20, 20], 4, false, { align: 'end', content: null }).tops,
    ).toEqual([0, 24]);
    expect(stackLinesAligned([20, 20], 4, false, { content: 100 }).tops).toEqual([0, 24]);
  });

  it('reverse keeps the first line at the end of the block and spreads in the visual order', () => {
    expect(
      stackLinesAligned([10, 20], 0, true, { align: 'space-between', content: 100 }).tops,
    ).toEqual([90, 0]);
  });
});

describe('alignLines in a frame with wrap', () => {
  const five = host({ type: 'row', wrap: 'wrap', gap: 8, lineGap: 12 }, kids(5));

  it('without it the lines stack at the start (as before)', () => {
    const { at } = build(five);
    expect([at('k0').y, at('k3').y]).toEqual([0, 32]);
  });

  it('center centers the two lines in the taller box: 200 − 52 = 148 left, 74 above', () => {
    const { at, warnings } = build(
      host(
        { type: 'row', wrap: 'wrap', gap: 8, lineGap: 12, alignLines: 'center' },
        kids(5),
      ),
    );
    expect([at('k0').y, at('k3').y]).toEqual([74, 106]);
    expect(warnings).toEqual([]);
  });

  it('end and space-between', () => {
    const lines = (alignLines: string) => {
      const { at } = build(
        host({ type: 'row', wrap: 'wrap', lineGap: 12, alignLines }, kids(5)),
      );
      return [at('k0').y, at('k3').y];
    };
    expect(lines('end')).toEqual([148, 180]);
    expect(lines('space-between')).toEqual([0, 180]);
  });

  it('wrap-reverse spreads in the visual order', () => {
    const { at } = build(
      host(
        { type: 'row', wrap: 'wrap-reverse', lineGap: 12, alignLines: 'end' },
        kids(5),
      ),
    );
    // The first line is at the bottom of the block, the block at the end of the box.
    expect([at('k0').y, at('k3').y]).toEqual([180, 148]);
  });

  it('in a version before 5 the key is ignored by the engine', () => {
    const { at } = build(
      host({ type: 'row', wrap: 'wrap', lineGap: 12, alignLines: 'end' }, kids(5)),
      4,
    );
    expect(at('k0').y).toBe(0);
  });
});

describe('reverseLines in a grid', () => {
  const lines = (extra: Json) =>
    host({ type: 'grid', columns: 2, gap: 4, lineGap: 6, ...extra }, [
      rect('a', 50, 10),
      rect('b', 50, 10),
      rect('c', 50, 30),
      rect('d', 50, 30),
    ]);

  it('puts the last line first, each line keeping its order', () => {
    const { at } = build(lines({ reverseLines: true }));
    // Lines: [a b] (10) and [c d] (30), total 46: [c d] on top, [a b] below.
    expect([at('c').y, at('d').y]).toEqual([0, 0]);
    expect([at('a').y, at('b').y]).toEqual([36, 36]);
    expect(at('c').x).toBeLessThan(at('d').x);
    expect(at('a').x).toBeLessThan(at('b').x);
  });

  it('without it, or false, the lines keep their order', () => {
    for (const extra of [{}, { reverseLines: false }]) {
      const { at } = build(lines(extra));
      expect([at('a').y, at('c').y]).toEqual([0, 16]);
    }
  });

  it('is different from reverse, which flips the whole child list', () => {
    const { at } = build(lines({ reverse: true }));
    expect(at('d').y).toBe(0);
    expect(at('d').x).toBeLessThan(at('c').x);
  });
});

describe('the A5 keys by formatVersion and layout type', () => {
  const issues = (layout: Json, version: number, type = 'frame'): string[] =>
    validateComponent(
      file(
        type === 'frame'
          ? host(layout, kids(2))
          : {
              ...host({ type: 'row' }, []),
              children: [{ type: 'slot', name: 's', layout }],
            },
        version,
      ),
    );

  it('each new key in formatVersion 4 is `only allowed with formatVersion 5`', () => {
    const only = 'only allowed with formatVersion 5';
    expect(issues({ type: 'grid', columnWidth: 100 }, 4)).toContain(
      `template.layout.columnWidth: ${only}`,
    );
    expect(issues({ type: 'grid', rowHeight: 40 }, 4)).toContain(
      `template.layout.rowHeight: ${only}`,
    );
    expect(issues({ type: 'grid', columns: 2, justifyTracks: 'end' }, 4)).toContain(
      `template.layout.justifyTracks: ${only}`,
    );
    expect(issues({ type: 'grid', columns: 2, reverseLines: true }, 4)).toContain(
      `template.layout.reverseLines: ${only}`,
    );
    expect(issues({ type: 'row', wrap: 'wrap', alignLines: 'end' }, 4)).toContain(
      `template.layout.alignLines: ${only}`,
    );
  });

  it('in formatVersion 5 the valid forms have no issue', () => {
    expect(
      issues(
        {
          type: 'grid',
          columnWidth: 100,
          justifyTracks: 'space-between',
          reverseLines: true,
        },
        5,
      ),
    ).toEqual([]);
    expect(issues({ type: 'grid', rowHeight: 40 }, 5)).toEqual([]);
    expect(issues({ type: 'row', wrap: 'wrap', alignLines: 'center' }, 5)).toEqual([]);
  });

  it('columnWidth and rowHeight join the "exactly one" track keys, and need a number greater than 0', () => {
    expect(issues({ type: 'grid', columnWidth: 100, columns: 2 }, 5).join()).toContain(
      'exactly one',
    );
    expect(issues({ type: 'grid', columnWidth: 0 }, 5).join()).toContain(
      'greater than 0',
    );
    expect(issues({ type: 'grid' }, 5).join()).toContain('exactly one');
  });

  it('justifyTracks and reverseLines only on a grid; alignLines only with wrap', () => {
    expect(issues({ type: 'row', justifyTracks: 'end' }, 5).join()).toContain(
      'only valid in a grid layout',
    );
    expect(issues({ type: 'column', reverseLines: true }, 5).join()).toContain(
      'only valid in a grid layout',
    );
    expect(issues({ type: 'row', alignLines: 'end' }, 5).join()).toContain(
      'only valid with wrap',
    );
    expect(
      issues({ type: 'grid', columns: 2, alignLines: 'end' }, 5).length,
    ).toBeGreaterThan(0);
    expect(
      issues({ type: 'grid', columns: 2, justifyTracks: 'stretch' }, 5).length,
    ).toBeGreaterThan(0);
  });

  it('a slot layout takes the keys too', () => {
    expect(
      issues({ type: 'grid', columnWidth: 100, reverseLines: true }, 5, 'slot'),
    ).toEqual([]);
    expect(issues({ type: 'grid', columnWidth: 100 }, 4, 'slot').join()).toContain(
      'only allowed with formatVersion 5',
    );
  });
});
