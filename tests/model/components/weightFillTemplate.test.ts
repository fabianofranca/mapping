// WF2 of #5622 (decisions 7 to 14): `weightFill` on a template node and the component root. A `weightFill: false`
// child takes only what it needs within its share; the leftover stays in the slot and is not redistributed.
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_FORMAT_VERSIONS,
  COMPONENT_FORMAT_VERSION_LAYOUT,
  COMPONENT_FORMAT_VERSION_WEIGHT_FILL,
  type ComponentFile,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { containerReads } from '../../../src/model/components/container';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';
import type { FrameNode, SceneNode } from '../../../src/model/components/scene';

type Raw = Record<string, unknown>;

const FONT = { size: 10, weight: 600, lineHeight: 12 };
const frame = (over: Raw, children: Raw[] = []): Raw => ({
  type: 'frame',
  children,
  ...over,
});
const rect = (width: number | string, height: number | string, over: Raw = {}): Raw => ({
  type: 'rect',
  width,
  height,
  ...over,
});
/** A `fill` child with the weight pair, around a content that is `own` px wide. */
const own = (size: number, over: Raw = {}): Raw =>
  frame({ width: 'fill', height: 10, layout: { type: 'row' }, ...over }, [
    rect(size, 10),
  ]);

function file(
  template: Raw,
  formatVersion: number = COMPONENT_FORMAT_VERSION_WEIGHT_FILL,
  extra: Raw = {},
): ComponentFile {
  return {
    format: 'mapping-component',
    formatVersion,
    id: 'wf',
    name: 'WF',
    size: { width: 300, height: 20 },
    template,
    ...extra,
  } as unknown as ComponentFile;
}

const options = { measure: approximateMeasurer };
const draw = (template: Raw, width = 300, values = {}) =>
  instantiate(file(template), values, { x: 0, y: 0, width, height: 20 }, options);
const row = (gap: number, children: Raw[], over: Raw = {}): Raw =>
  frame({ width: 300, height: 20, layout: { type: 'row', gap, ...over } }, children);
const kids = (root: SceneNode): SceneNode[] => [...(root as FrameNode).children];
const widths = (root: SceneNode) => kids(root).map((k) => k.width);
const xs = (root: SceneNode) => kids(root).map((k) => k.transform[4]);

describe('the version', () => {
  it('is provisional and the next after the child layout', () => {
    expect(COMPONENT_FORMAT_VERSION_WEIGHT_FILL).toBe(
      COMPONENT_FORMAT_VERSION_LAYOUT + 1,
    );
    expect(COMPONENT_FORMAT_VERSIONS).toContain(COMPONENT_FORMAT_VERSION_WEIGHT_FILL);
  });
});

describe('decision 7: a weightFill: false child takes its own size within its share', () => {
  it('[own 120 false, px 24] in 300 with gap 8: 120 at 0 and 24 at 128', () => {
    const { root } = draw(
      row(8, [own(120, { weight: 1, weightFill: false }), rect(24, 10)]),
    );
    expect(widths(root)).toEqual([120, 24]);
    expect(xs(root)).toEqual([0, 128]);
  });

  it('without weightFill, or true, it takes 268 and the next sits at 276', () => {
    for (const extra of [{}, { weightFill: true }]) {
      const { root } = draw(row(8, [own(120, { weight: 1, ...extra }), rect(24, 10)]));
      expect(widths(root)).toEqual([268, 24]);
      expect(xs(root)).toEqual([0, 276]);
    }
  });

  it('[own 40, own 200] false: shares 150 and 150 give 40 and 150, no redistribution', () => {
    const { root } = draw(
      row(0, [
        own(40, { weight: 1, weightFill: false }),
        own(200, { weight: 1, weightFill: false }),
      ]),
    );
    expect(widths(root)).toEqual([40, 150]);
  });

  it('space-between places what is left between them', () => {
    const { root } = draw(
      row(
        0,
        [
          own(40, { weight: 1, weightFill: false }),
          own(200, { weight: 1, weightFill: false }),
        ],
        { justify: 'space-between' },
      ),
    );
    expect(widths(root)).toEqual([40, 150]);
    expect(xs(root)).toEqual([0, 150]);
  });

  it('weights 2 and 1, own 250 each: 200 and 100', () => {
    const { root } = draw(
      row(0, [
        own(250, { weight: 2, weightFill: false }),
        own(250, { weight: 1, weightFill: false }),
      ]),
    );
    expect(widths(root)).toEqual([200, 100]);
  });

  it('[own 40 false, weight 1 true]: 40 and 150, the true one does not get the leftover', () => {
    const { root } = draw(
      row(0, [own(40, { weight: 1, weightFill: false }), own(10, { weight: 1 })]),
    );
    expect(widths(root)).toEqual([40, 150]);
  });

  it('a px 24 weighted child cannot grow past its own size either (min(px, share))', () => {
    const { root } = draw(
      row(0, [
        frame({ width: 'fill', height: 10, weight: 1, weightFill: false }, [
          rect(24, 10),
        ]),
      ]),
    );
    expect(widths(root)).toEqual([24]);
  });
});

describe('decision 8: in a hug parent', () => {
  const hugRow = (children: Raw[]): Raw =>
    frame({ width: 'fill', height: 20, layout: { type: 'column', align: 'start' } }, [
      frame({ width: 'hug', height: 20, layout: { type: 'row' } }, children),
    ]);
  const inner = (root: SceneNode): SceneNode => kids(root)[0] as SceneNode;
  const pair = (a: number, b: number): Raw[] => [
    own(a, { weight: 1, weightFill: false }),
    own(b, { weight: 1, weightFill: false }),
  ];

  it('passed 300 with [30, 70] it gives 30 and 70 and a content of 100', () => {
    const { root } = draw(hugRow(pair(30, 70)), 300);
    expect(widths(inner(root))).toEqual([30, 70]);
    expect(inner(root).width).toBe(100);
  });

  it('passed 100 with [80, 80] it gives 50 and 50', () => {
    const { root } = draw(hugRow(pair(80, 80)), 100);
    expect(widths(inner(root))).toEqual([50, 50]);
    expect(inner(root).width).toBe(100);
  });

  it.each([
    [20, 100],
    [150, 10],
    [30, 70],
  ])(
    'a fill-the-share sibling gets what is left after a kept child (%i, %i)',
    (kept, other) => {
      const { root, warnings } = draw(
        hugRow([own(kept, { weight: 1, weightFill: false }), own(other, { weight: 1 })]),
        300,
      );
      expect(widths(inner(root))).toEqual([kept, other]);
      expect(inner(root).width).toBe(kept + other);
      expect(warnings).toEqual([]);
    },
  );
});

describe('decision 11: text', () => {
  const longText = 'x'.repeat(100);
  const label = (value: string, over: Raw = {}): Raw => ({
    type: 'text',
    text: value,
    width: 'fill',
    font: { ...FONT, ellipsis: true },
    ...over,
  });

  it('an ellipsis text with a long line is cut at its share and the icon stays visible', () => {
    const { root } = draw(
      row(8, [label(longText, { weight: 1, weightFill: false }), rect(24, 24)]),
    );
    expect(widths(root)).toEqual([268, 24]);
    expect(xs(root)[1]).toBe(276);
  });

  it('a short text takes its own width and the icon sits right after it', () => {
    const { root } = draw(
      row(8, [label('hello', { weight: 1, weightFill: false }), rect(24, 24)]),
    );
    const [t, icon] = kids(root);
    expect(t?.width).toBe(
      approximateMeasurer('hello', { ...FONT, letterSpacing: 0 } as never, undefined)
        .width,
    );
    expect(icon?.transform[4]).toBe((t?.width ?? 0) + 8);
  });
});

describe('decision 12: floors and caps', () => {
  it('a minWidth 48 over a 20 content takes 48 alone in 300', () => {
    const { root } = draw(
      row(0, [own(20, { weight: 1, weightFill: false, minWidth: 48 })]),
    );
    expect(widths(root)).toEqual([48]);
  });

  it('a maxWidth 100 over a 150 content takes 100', () => {
    const { root } = draw(
      row(0, [own(150, { weight: 1, weightFill: false, maxWidth: 100 })]),
    );
    expect(widths(root)).toEqual([100]);
  });
});

describe('the value of weightFill', () => {
  it('an expression gives the boolean', () => {
    const tpl = row(0, [
      own(40, { weight: 1, weightFill: { $field: 'f' } }),
      own(10, { weight: 1 }),
    ]);
    expect(widths(draw(tpl, 300, { f: false }).root)).toEqual([40, 150]);
    expect(widths(draw(tpl, 300, { f: true }).root)).toEqual([150, 150]);
  });

  it('a non-boolean result warns and takes the default', () => {
    const tpl = row(0, [own(40, { weight: 1, weightFill: { $field: 'f' } })]);
    const result = draw(tpl, 300, { f: 'abc' });
    expect(result.warnings).toContain('invalid value in weightFill: abc');
    expect(widths(result.root)).toEqual([300]);
  });

  it('a component without weightFill draws as before', () => {
    const { root } = draw(row(8, [own(120, { weight: 1 }), rect(24, 10)]));
    expect(widths(root)).toEqual([268, 24]);
  });
});

describe('validation (decision 14)', () => {
  const issues = (template: Raw, version?: number, extra: Raw = {}): string =>
    validateComponent(file(template, version, extra)).join('\n');

  it('a valid pair is accepted on a node and at the root', () => {
    expect(
      validateComponent(
        file(row(0, [own(10, { weight: 1, weightFill: false })]), undefined, {
          weight: 1,
          weightFill: false,
          sizing: { width: 'fill', height: 20 },
        }),
      ),
    ).toEqual([]);
  });

  it('weightFill without weight on a node is only valid next to weight', () => {
    expect(issues(row(0, [own(10, { weightFill: false })]))).toContain(
      'weightFill: only valid next to weight',
    );
  });

  it('weightFill at the root without a root weight is only valid next to weight', () => {
    expect(issues(row(0, [own(10)]), undefined, { weightFill: false })).toContain(
      'weightFill: only valid next to weight',
    );
  });

  it('a literal at the previous version is only allowed with the new one', () => {
    const found = issues(
      row(0, [own(10, { weight: 1, weightFill: false })]),
      COMPONENT_FORMAT_VERSION_LAYOUT,
    );
    expect(found).toContain(
      `only allowed with formatVersion ${COMPONENT_FORMAT_VERSION_WEIGHT_FILL}`,
    );
    const root = issues(row(0, [own(10)]), COMPONENT_FORMAT_VERSION_LAYOUT, {
      weight: 1,
      weightFill: false,
    });
    expect(root).toContain(
      `only allowed with formatVersion ${COMPONENT_FORMAT_VERSION_WEIGHT_FILL}`,
    );
  });

  it('a non-boolean literal is refused', () => {
    expect(issues(row(0, [own(10, { weight: 1, weightFill: 'no' })]))).toContain(
      'weightFill',
    );
  });

  it('a component node keeps weightFill next to weight', () => {
    const node = {
      type: 'component',
      id: 'button',
      width: 'fill',
      weight: 1,
      weightFill: false,
    };
    expect(issues(row(0, [node]))).not.toContain('weightFill');
  });
});

describe('review fixes (code review of WF2)', () => {
  it('a repeat carries weightFill to the frame it generates', () => {
    const tpl = row(0, [
      {
        type: 'repeat',
        field: 'rows',
        weight: 1,
        weightFill: false,
        template: frame({ width: 'hug', height: 10 }, [rect(40, 10)]),
      },
      rect(24, 10),
    ]);
    const { root } = draw(tpl, 300, { rows: [{}] });
    expect(widths(root)[0]).toBe(40);
  });

  it('a root weightFill that cites $container.* counts as a container read', () => {
    const parsed = parseComponent({
      ...file(row(0, [own(10)]), undefined, {
        weight: 1,
        weightFill: { $field: '$container.width' },
      }),
    });
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    expect(containerReads(parsed.component).has('width')).toBe(true);
  });

  it('a root weightFill gets the same checks as the root weight', () => {
    expect(
      validateComponent(
        file(row(0, [own(10)]), undefined, {
          weight: 1,
          weightFill: { $gt: [{ $size: 'width' }, 10] },
        }),
      ).join('\n'),
    ).toContain('weightFill');
  });
});
