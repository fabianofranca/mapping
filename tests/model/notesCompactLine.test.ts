// A2 of stage #5789 (decisions 28 to 30): on the compact card the style chip shrinks with an ellipsis so that the tag
// dots always fit, centered in the line with the title.
import { describe, expect, it } from 'vitest';
import { NOTES_ID } from '../../libraries/notes';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { applyTokens } from '../../src/model/components/tokens';
import { type SceneNode } from '../../src/model/components/scene';
import { notesCatalog } from './notesFixtures';

const component = notesCatalog().get(NOTES_ID)!.byType.get('note')!;

const LONG_TITLE =
  'A very long title that cannot fit on the single line of a compact card at all';
const LONG_STYLE = 'A very long business rule kind name';
const WIDTHS = [160, 200, 240, 300];
const THEMES = ['light', 'dark', 'system'] as const;

const tags = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    $tag_name: `tag ${index}`,
    $tag_color: '#D92D20',
    $tag_icon: '',
    $tag_index: index,
  }));

interface Options {
  width: number;
  title?: string | null;
  style?: string | null;
  tagCount?: number;
  theme?: (typeof THEMES)[number];
  noteType?: string;
}

function draw({
  width,
  title = LONG_TITLE,
  style = LONG_STYLE,
  tagCount = 3,
  theme = 'light',
  noteType = 'compact card',
}: Options) {
  const tokens = component.tokenTables!.get({ mode: 'light' });
  return instantiate(
    applyTokens(component, tokens),
    {
      title,
      tags: null,
      text: null,
      rows: null,
      details: null,
      links: null,
      noteType,
      theme,
      color: null,
      accent: null,
      icon: null,
      author: null,
      '$columns:rows': [],
      '$tags:tags': tags(tagCount),
    } as never,
    { x: 0, y: 0, width, height: 40 },
    {
      measure: approximateMeasurer,
      tokens,
      ...(style ? { style: { name: style } } : {}),
    },
  );
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly node: SceneNode;
}

/** The absolute box of every visible node with that name. */
function boxes(root: SceneNode, name: string): Box[] {
  const out: Box[] = [];
  const go = (node: SceneNode, ox: number, oy: number): void => {
    if (!node.visible) return;
    const x = ox + node.transform[4];
    const y = oy + node.transform[5];
    if (node.name === name)
      out.push({ x, y, width: node.width, height: node.height, node });
    if ('children' in node) for (const child of node.children) go(child, x, y);
  };
  go(root, 0, 0);
  return out;
}

const center = (b: Box) => b.y + b.height / 2;
/** The room the chip and the title share: the card minus the stripe, the paddings, the gaps and the dots. */
const freeWidth = (width: number, tagCount: number) => width - 44 - 12 * tagCount;

const ellipsized = (root: SceneNode): boolean => {
  const [name] = boxes(root, 'chip-name');
  if (!name || name.node.type !== 'text') return false;
  const { fontSize, fontWeight, lineHeight } = name.node.style;
  const font = { size: fontSize, weight: fontWeight, lineHeight, letterSpacing: 0 };
  const full = approximateMeasurer(name.node.text, font as never, undefined);
  return name.node.style.ellipsis === true && name.width < full.width;
};

describe.each(THEMES)('the compact line in the %s theme', (theme) => {
  it.each(WIDTHS)(
    'at %i px the three dots show inside the card, centered with the title',
    (width) => {
      const drawn = draw({ width, theme });
      const dots = boxes(drawn.root, 'tag-dot');
      const [title] = boxes(drawn.root, 'title');
      expect(dots).toHaveLength(3);
      for (const dot of dots) {
        expect(dot.x).toBeGreaterThanOrEqual(0);
        expect(dot.x + dot.width).toBeLessThanOrEqual(width);
        expect(center(dot)).toBeCloseTo(center(title!), 1);
      }
      expect(title!.width).toBeGreaterThan(0);
      expect(drawn.warnings).toEqual([]);
    },
  );

  it.each(WIDTHS)(
    'at %i px the chip takes at most half of the free width, with an ellipsis',
    (width) => {
      const drawn = draw({ width, theme });
      const [chip] = boxes(drawn.root, 'chip');
      const half = freeWidth(width, 3) / 2;
      if (half < 30) {
        expect(chip).toBeUndefined();
        return;
      }
      expect(chip!.width).toBeLessThanOrEqual(half + 0.5);
      expect(ellipsized(drawn.root)).toBe(true);
      const [name] = boxes(drawn.root, 'chip-name');
      expect(name!.x + name!.width).toBeLessThanOrEqual(chip!.x + chip!.width + 0.5);
    },
  );

  it('with no title the chip may take all of the free width', () => {
    const drawn = draw({ width: 240, title: null, theme });
    const [chip] = boxes(drawn.root, 'chip');
    expect(chip!.width).toBeGreaterThan(freeWidth(240, 3) / 2);
    expect(chip!.width).toBeLessThanOrEqual(freeWidth(240, 3) + 0.5);
    expect(boxes(drawn.root, 'tag-dot')).toHaveLength(3);
    expect(drawn.warnings).toEqual([]);
  });

  it('with nine tags at 160 the chip hides and the nine dots show', () => {
    const drawn = draw({ width: 160, tagCount: 9, theme });
    expect(boxes(drawn.root, 'chip')).toHaveLength(0);
    const dots = boxes(drawn.root, 'tag-dot');
    expect(dots).toHaveLength(9);
    for (const dot of dots) expect(dot.x + dot.width).toBeLessThanOrEqual(160);
    expect(drawn.warnings).toEqual([]);
  });

  it('with no style there is no chip and the title takes the line', () => {
    const drawn = draw({ width: 240, style: null, theme });
    expect(boxes(drawn.root, 'chip')).toHaveLength(0);
    const [title] = boxes(drawn.root, 'title');
    // 240 minus the stripe (4), the paddings (24), one gap (8) and three dots (32).
    expect(title!.width).toBeCloseTo(172, 0);
    expect(drawn.warnings).toEqual([]);
  });
});

describe('the chip of the other types', () => {
  it.each(['sticky', 'card'])('the %s chip keeps its full name', (noteType) => {
    const drawn = draw({ width: 160, noteType, tagCount: 3 });
    const [chip] = boxes(drawn.root, 'chip');
    const [name] = boxes(drawn.root, 'chip-name');
    expect(chip).toBeDefined();
    expect(ellipsized(drawn.root)).toBe(false);
    expect(name!.node.type === 'text' && name!.node.style.ellipsis).not.toBe(true);
  });
});
