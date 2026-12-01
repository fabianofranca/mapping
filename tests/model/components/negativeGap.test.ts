// A negative `gap` in `row`/`column` (component formatVersion 4, stage #3131, FB4, decision 10): the children
// overlap, a later child draws on top, and the `hug` main size is the sum floored at the largest child.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../../src/model/components/instantiate';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';
import type { FrameNode, SceneNode } from '../../../src/model/components/scene';

type Raw = Record<string, unknown>;

const NEGATIVE = 'expected a number greater than or equal to 0';

function file(template: Raw, version = 4, extra: Raw = {}): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 200, height: 100 },
    ...extra,
    template,
  };
}

const rect = (width: number, extra: Raw = {}): Raw => ({
  type: 'rect',
  width,
  height: 32,
  ...extra,
});

const flow = (layout: Raw, children: Raw[], extra: Raw = {}): Raw => ({
  type: 'frame',
  layout: { type: 'row', ...layout },
  children,
  ...extra,
});

function parsed(input: unknown) {
  const r = parseComponent(input);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.component;
}

/** The `x` of each child of the root, in drawing order. */
function xs(input: unknown, values: Record<string, unknown> = {}, width = 200): number[] {
  const drawn = instantiate(
    parsed(input),
    values as never,
    { x: 0, y: 0, width, height: 100 },
    { measure: approximateMeasurer },
  );
  return (drawn.root as FrameNode).children.map((c: SceneNode) => c.transform[4]);
}

/** The hug size of the component (both axes hug). */
function hug(input: unknown, values: Record<string, unknown> = {}) {
  const { width, height } = measureComponent(
    parsed(input),
    values as never,
    { width: null, height: null },
    { measure: approximateMeasurer },
  );
  return { width, height };
}

const avatars = (n: number): Raw[] => Array.from({ length: n }, () => rect(32));

describe('a negative gap in the validator', () => {
  it('is valid in a row/column layout, literal or by expression, in formatVersion 4', () => {
    for (const gap of [-8, { $field: 'g', default: -8 }])
      expect(validateComponent(file(flow({ gap }, avatars(2))))).toEqual([]);
    expect(
      validateComponent(file(flow({ type: 'column', gap: -8 }, avatars(2)))),
    ).toEqual([]);
  });

  it('is valid in a repeat (its gap and its layout.gap)', () => {
    const template = flow({ type: 'row' }, [rect(20)]);
    expect(
      validateComponent(
        file(
          flow({}, [
            { type: 'repeat', field: 'rows', direction: 'row', gap: -4, template },
          ]),
        ),
      ),
    ).toEqual([]);
    expect(
      validateComponent(
        file(
          flow({}, [
            {
              type: 'repeat',
              field: 'rows',
              layout: { type: 'row', gap: -4 },
              template,
            },
          ]),
        ),
      ),
    ).toEqual([]);
  });

  it('is valid in a slot layout', () => {
    expect(
      validateComponent(
        file(flow({}, [{ type: 'slot', layout: { type: 'row', gap: -12 } }])),
      ),
    ).toEqual([]);
  });

  it('keeps the error for a literal grid gap and for lineGap', () => {
    expect(
      validateComponent(file(flow({ type: 'grid', columns: 2, gap: -4 }, avatars(2)))),
    ).toEqual([`template.layout.gap: ${NEGATIVE}`]);
    expect(
      validateComponent(
        file(flow({ type: 'grid', columns: 2, lineGap: -4 }, avatars(2))),
      ),
    ).toEqual([`template.layout.lineGap: ${NEGATIVE}`]);
    expect(
      validateComponent(file(flow({ wrap: 'wrap', lineGap: -4 }, avatars(2)))),
    ).toEqual([`template.layout.lineGap: ${NEGATIVE}`]);
  });

  it('keeps the error for a negative literal in formatVersions 1 to 3', () => {
    for (const version of [1, 2, 3])
      expect(validateComponent(file(flow({ gap: -4 }, avatars(2)), version))).toEqual([
        `template.layout.gap: ${NEGATIVE}`,
      ]);
    expect(
      validateComponent(
        file(
          flow({}, [
            {
              type: 'repeat',
              field: 'rows',
              gap: -4,
              template: flow({}, [rect(20)]),
            },
          ]),
          3,
        ),
      ),
    ).toEqual([`template.children[0].gap: ${NEGATIVE}`]);
  });

  it('keeps the error for a negative number inside a gap expression in formatVersions 1 to 3', () => {
    for (const version of [1, 3]) {
      expect(
        validateComponent(
          file(flow({ gap: { $field: 'g', default: -4 } }, avatars(2)), version),
        ),
      ).toEqual([`template.layout.gap.default: ${NEGATIVE}`]);
      expect(
        validateComponent(
          file(
            flow({ gap: { $if: { $has: 'g' }, then: 4, else: -4 } }, avatars(2)),
            version,
          ),
        ),
      ).toEqual([`template.layout.gap.else: ${NEGATIVE}`]);
      expect(
        validateComponent(
          file(
            flow(
              { gap: { $switch: 'k', cases: { a: -2, b: 3 }, default: -1 } },
              avatars(2),
            ),
            version,
          ),
        ),
      ).toEqual([
        `template.layout.gap.cases.a: ${NEGATIVE}`,
        `template.layout.gap.default: ${NEGATIVE}`,
      ]);
    }
    expect(
      validateComponent(
        file(
          flow({}, [
            {
              type: 'repeat',
              field: 'rows',
              gap: { $field: 'g', default: -4 },
              template: flow({}, [rect(20)]),
            },
          ]),
          3,
        ),
      ),
    ).toEqual([`template.children[0].gap.default: ${NEGATIVE}`]);
  });

  it('a non-number gap still fails', () => {
    expect(validateComponent(file(flow({ gap: 'x' }, avatars(2))))).toHaveLength(1);
  });
});

describe('a negative gap in the engine (row and column)', () => {
  it('four 32 px avatars with gap -8 hug 104 wide and overlap by 8', () => {
    const component = file(flow({ gap: -8 }, avatars(4)));
    expect(hug(component).width).toBe(104);
    expect(xs(component)).toEqual([0, 24, 48, 72]);
  });

  it('the drawing order stays the children order (a later child is on top)', () => {
    const drawn = instantiate(
      parsed(file(flow({ gap: -8 }, [rect(32, { name: 'a' }), rect(32, { name: 'b' })]))),
      {},
      { x: 0, y: 0, width: 200, height: 100 },
      { measure: approximateMeasurer },
    );
    expect((drawn.root as FrameNode).children.map((c) => c.name)).toEqual(['a', 'b']);
  });

  it('a column hugs the sum minus the overlaps too', () => {
    const component = file(
      flow({ type: 'column', gap: -6 }, [
        rect(32, { height: 20 }),
        rect(32, { height: 20 }),
        rect(32, { height: 20 }),
      ]),
    );
    expect(hug(component).height).toBe(48);
  });

  it('the hug never goes below the largest child', () => {
    const component = file(flow({ gap: -50 }, avatars(2)));
    expect(hug(component).width).toBe(32);
  });

  it('the padding adds to the floored hug', () => {
    const component = file(flow({ gap: -50, padding: 4 }, avatars(2)));
    expect(hug(component).width).toBe(40);
  });

  it('a negative gap by expression gives the same result', () => {
    const component = file(flow({ gap: { $field: 'g', default: 0 } }, avatars(4)));
    expect(hug(component, { g: -8 }).width).toBe(104);
    expect(hug(component, { g: 8 }).width).toBe(152);
  });

  it('a positive gap lays out as before', () => {
    const component = file(flow({ gap: 8 }, avatars(4)));
    expect(hug(component).width).toBe(152);
    expect(xs(component)).toEqual([0, 40, 80, 120]);
  });

  it('wrap fits each line with the same sum', () => {
    // 40 + (-10) + 40 = 70 fits in 80; a third child (100) breaks the line.
    const component = file(
      flow({ gap: -10, wrap: 'wrap' }, [rect(40), rect(40), rect(40)]),
      4,
      { size: { width: 80, height: 100 } },
    );
    const drawn = instantiate(
      parsed(component),
      {},
      { x: 0, y: 0, width: 80, height: 100 },
      { measure: approximateMeasurer },
    );
    const kids = (drawn.root as FrameNode).children;
    expect(kids.map((c) => [c.transform[4], c.transform[5]])).toEqual([
      [0, 0],
      [30, 0],
      [0, 32],
    ]);
  });

  it('space-between computes the slack with the negative gap', () => {
    // used 60 - 10 = 50, free 50 over 2 spaces: 25 each.
    const component = file(
      flow({ gap: -5, justify: 'space-between' }, [rect(20), rect(20), rect(20)]),
      4,
      { size: { width: 100, height: 100 } },
    );
    expect(xs(component, {}, 100)).toEqual([0, 40, 80]);
  });

  it('fill shares what is left plus the overlaps', () => {
    const component = file(
      flow({ gap: -10 }, [rect(20), rect(20, { width: 'fill' })]),
      4,
      { size: { width: 100, height: 100 } },
    );
    const drawn = instantiate(
      parsed(component),
      {},
      { x: 0, y: 0, width: 100, height: 100 },
      { measure: approximateMeasurer },
    );
    const kids = (drawn.root as FrameNode).children;
    expect(kids.map((c) => [c.transform[4], c.width])).toEqual([
      [0, 20],
      [10, 90],
    ]);
  });

  it('reverse mirrors the overlapped row', () => {
    const component = file(flow({ gap: -8, reverse: true }, avatars(2)));
    expect(xs(component)).toEqual([168, 144].map((x) => x));
  });
});

const rows = (n: number): Raw[] => Array.from({ length: n }, (_, i) => ({ k: `r${i}` }));

describe('a negative gap in a repeat', () => {
  const template = flow({}, [rect(20)], { width: 20, height: 32 });

  it('its gap overlaps the rows', () => {
    const component = file(
      flow({}, [
        {
          type: 'repeat',
          field: 'rows',
          direction: 'row',
          gap: -4,
          template,
        },
      ]),
      4,
    );
    expect(hug(component, { rows: rows(3) }).width).toBe(52);
  });

  it('its layout.gap overlaps the rows', () => {
    const component = file(
      flow({}, [
        {
          type: 'repeat',
          field: 'rows',
          layout: { type: 'row', gap: -4 },
          template,
        },
      ]),
      4,
    );
    expect(hug(component, { rows: rows(3) }).width).toBe(52);
  });

  it('distribute "fill" splits the axis minus the (negative) gaps', () => {
    const component = file(
      flow({}, [
        {
          type: 'repeat',
          field: 'rows',
          direction: 'row',
          gap: -10,
          distribute: 'fill',
          template: flow({}, [rect(20)], { height: 32 }),
        },
      ]),
      4,
      { size: { width: 100, height: 100 } },
    );
    const drawn = instantiate(
      parsed(component),
      { rows: rows(3) } as never,
      { x: 0, y: 0, width: 100, height: 100 },
      { measure: approximateMeasurer },
    );
    const group = (drawn.root as FrameNode).children[0] as FrameNode;
    expect(group.children.map((c) => [c.transform[4], c.width])).toEqual([
      [0, 40],
      [30, 40],
      [60, 40],
    ]);
  });
});

describe('a negative gap that does not apply', () => {
  it('a grid whose type comes from an expression uses 0', () => {
    const component = file(
      flow(
        {
          type: { $field: 'kind', default: 'grid' },
          columns: 2,
          gap: { $field: 'g', default: -4 },
        },
        [rect(32), rect(32)],
      ),
      4,
      { size: { width: 100, height: 100 } },
    );
    // Two equal tracks of 50, no gap: the second column starts at 50.
    expect(xs(component, {}, 100)).toEqual([0, 50]);
  });

  it('a formatVersion 3 file whose expression gives -4 uses 0', () => {
    const component = file(flow({ gap: { $field: 'g', default: 0 } }, avatars(2)), 3);
    expect(xs(component, { g: -4 })).toEqual([0, 32]);
    expect(hug(component, { g: -4 }).width).toBe(64);
  });
});
