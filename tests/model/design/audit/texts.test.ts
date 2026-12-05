import { describe, expect, it } from 'vitest';
import type {
  ComponentDrawing,
  ComponentDrawings,
  FrameNode,
  Rect,
  SceneNode,
} from '../../../../src/model';
import {
  baseNode,
  type Matrix,
  type SceneTextRun,
  type TextNode,
  type TextStyle,
} from '../../../../src/model/components/scene';
import { drawingTexts, drawnTexts } from '../../../../src/model/design/audit/texts';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../../../support/screenLibraries';
import { buildScreen } from './support';

// The texts of a drawing (stage #3587, decision 14): each visible text with its box in container units, its
// sizes, weight, alignment, paint and a sample.

const R = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

const STYLE: TextStyle = {
  fontFamily: 'sans',
  fontSize: 14,
  fontWeight: 400,
  italic: false,
  align: 'left',
  verticalAlign: 'top',
};

interface TextOptions {
  readonly style?: Partial<TextStyle>;
  readonly runs?: readonly SceneTextRun[];
  readonly visible?: boolean;
  readonly opacity?: number;
  readonly at?: readonly [number, number];
  readonly size?: readonly [number, number];
  readonly color?: string;
  readonly rotation?: number;
  readonly scale?: number;
}

/** A text node of a hand-built scene. */
function text(id: string, value: string, o: TextOptions = {}): TextNode {
  const [x, y] = o.at ?? [0, 0];
  const [width, height] = o.size ?? [100, 20];
  const transform: Matrix = [1, 0, 0, 1, x, y];
  return {
    ...baseNode({
      id,
      name: id,
      transform,
      width,
      height,
      fills: [{ type: 'solid', color: o.color ?? '#111111' }],
      ...(o.visible === undefined ? {} : { visible: o.visible }),
      ...(o.opacity === undefined ? {} : { opacity: o.opacity }),
      ...(o.rotation === undefined ? {} : { rotation: o.rotation }),
      ...(o.scale === undefined ? {} : { scale: o.scale }),
    }),
    type: 'text',
    text: value,
    style: { ...STYLE, ...o.style },
    ...(o.runs === undefined ? {} : { runs: o.runs }),
  };
}

function run(value: string, size: number, weight = 400, color = '#222222'): SceneTextRun {
  return {
    text: value,
    fontFamily: 'sans',
    fontSize: size,
    fontWeight: weight,
    italic: false,
    color,
  };
}

interface FrameOptions {
  readonly visible?: boolean;
  readonly opacity?: number;
  readonly at?: readonly [number, number];
}

/** A frame of a hand-built scene. */
function frame(
  id: string,
  children: readonly SceneNode[],
  o: FrameOptions = {},
): FrameNode {
  const [x, y] = o.at ?? [0, 0];
  return {
    ...baseNode({
      id,
      name: id,
      transform: [1, 0, 0, 1, x, y],
      width: 200,
      height: 100,
      ...(o.visible === undefined ? {} : { visible: o.visible }),
      ...(o.opacity === undefined ? {} : { opacity: o.opacity }),
    }),
    type: 'frame',
    clip: false,
    cornerRadius: 0,
    children,
  };
}

/** The drawing of a marking at `rect` with `density`: the root carries `translate(rect) · scale(density)`. */
function drawingOf(
  children: readonly SceneNode[],
  rect: Rect = R(0, 0, 200, 100),
  density = 1,
): ComponentDrawing {
  const root: FrameNode = {
    ...frame('root', children),
    transform: [density, 0, 0, density, rect.x, rect.y],
    width: rect.width / density,
    height: rect.height / density,
  };
  return {
    markingId: 'M1',
    containerId: 'I1',
    annotationId: 'A1',
    specId: 'S1',
    layerId: 'L1',
    root,
    warnings: [],
    overflow: false,
    shortfalls: {},
    slots: [],
    slotOf: new Map(),
    inactiveFields: new Map(),
    slotIssues: [],
  };
}

describe('drawnTexts of a hand-built drawing', () => {
  it('carries the inline background of a run (the contrast check composites it under the run)', () => {
    const drawing = drawingOf([
      text('t', 'Mark', {
        runs: [{ ...run('Mark', 14), background: '#fff3b0' }],
      }),
    ]);
    expect(drawnTexts(drawing)[0]?.runs).toEqual([
      { text: 'Mark', size: 14, weight: 400, color: '#222222', background: '#fff3b0' },
    ]);
  });

  it('gives the size, weight, alignment, paint, text and sample of a text', () => {
    const drawing = drawingOf([
      text('t', 'Pay now', {
        style: { fontSize: 18, fontWeight: 600, align: 'center' },
        color: '#aa0000',
      }),
    ]);
    const [only, ...rest] = drawnTexts(drawing);
    expect(rest).toEqual([]);
    expect(only).toEqual({
      nodeId: 't',
      box: R(0, 0, 100, 20),
      sizes: [18],
      weight: 600,
      align: 'center',
      paint: [{ type: 'solid', color: '#aa0000' }],
      text: 'Pay now',
      sample: 'Pay now',
    });
  });

  it('puts the box in container units: the root origin and the nodes translations, divided by the density', () => {
    const drawing = drawingOf(
      [
        frame('inner', [text('t', 'Hello', { at: [4, 6], size: [50, 10] })], {
          at: [10, 20],
        }),
      ],
      R(40, 60, 200, 100),
      2,
    );
    // The marking is at (20, 30) in units; the frame adds (10, 20) and the text (4, 6).
    expect(drawnTexts(drawing).map((t) => t.box)).toEqual([R(34, 56, 50, 10)]);
  });

  it('keeps the unrotated, unscaled box of a rotated or scaled text', () => {
    const drawing = drawingOf([
      text('t', 'Tilted', { at: [5, 5], size: [60, 12], rotation: 90, scale: 2 }),
    ]);
    expect(drawnTexts(drawing).map((t) => t.box)).toEqual([R(5, 5, 60, 12)]);
  });

  it('gives one size per run of a rich text, and the heaviest weight', () => {
    const drawing = drawingOf([
      text('t', 'Total: 12', {
        runs: [run('Total: ', 12, 400, '#333333'), run('12', 20, 700, '#cc0000')],
        style: { fontSize: 12, fontWeight: 400 },
      }),
    ]);
    const [only] = drawnTexts(drawing);
    expect(only?.sizes).toEqual([12, 20]);
    expect(only?.weight).toBe(700);
    expect(only?.runs).toEqual([
      { text: 'Total: ', size: 12, weight: 400, color: '#333333' },
      { text: '12', size: 20, weight: 700, color: '#cc0000' },
    ]);
  });

  it('leaves the runs out of a text of a single style', () => {
    const [only] = drawnTexts(drawingOf([text('t', 'Plain')]));
    expect(only?.runs).toBeUndefined();
  });

  it('does not count a run with no text (an icon run) as a size', () => {
    const icon = run('', 40);
    const drawing = drawingOf([
      text('t', 'Go', { runs: [icon, run('Go', 14)], style: { fontSize: 14 } }),
    ]);
    expect(drawnTexts(drawing).map((t) => t.sizes)).toEqual([[14]]);
  });

  it.each([
    ['ltr', 'left', 'start'],
    ['ltr', 'right', 'end'],
    ['ltr', 'center', 'center'],
    ['ltr', 'justify', 'justify'],
    ['rtl', 'left', 'end'],
    ['rtl', 'right', 'start'],
    ['rtl', 'center', 'center'],
    ['rtl', 'justify', 'justify'],
  ] as const)('reads %s %s as %s', (direction, align, expected) => {
    const style: Partial<TextStyle> = {
      align,
      ...(direction === 'rtl' ? { direction: 'rtl' as const } : {}),
    };
    const [only] = drawnTexts(drawingOf([text('t', 'abc', { style })]));
    expect(only?.align).toBe(expected);
  });

  it('cuts the sample at 40 characters and keeps the full text', () => {
    const long = 'abcdefghij'.repeat(5);
    const [only] = drawnTexts(drawingOf([text('t', long)]));
    expect(only?.sample).toBe(long.slice(0, 40));
    expect(only?.text).toBe(long);
  });

  it('does not cut a character in two when it takes two code units', () => {
    const long = '\u{1F600}'.repeat(45);
    const [only] = drawnTexts(drawingOf([text('t', long)]));
    expect([...(only?.sample ?? '')]).toHaveLength(40);
  });

  it('leaves out a text that is not visible, on itself or on an ancestor', () => {
    const drawing = drawingOf([
      text('self', 'hidden', { visible: false }),
      frame('hiddenParent', [frame('deep', [text('child', 'hidden too')])], {
        visible: false,
      }),
      text('shown', 'shown'),
    ]);
    expect(drawnTexts(drawing).map((t) => t.nodeId)).toEqual(['shown']);
  });

  it('leaves out a text with opacity 0 on itself or on an ancestor', () => {
    const drawing = drawingOf([
      text('self', 'clear', { opacity: 0 }),
      frame('clearParent', [frame('deep', [text('child', 'clear too')])], {
        opacity: 0,
      }),
      frame('faint', [text('faintText', 'faint', { opacity: 0.1 })], { opacity: 0.5 }),
    ]);
    expect(drawnTexts(drawing).map((t) => t.nodeId)).toEqual(['faintText']);
  });

  it('leaves out an empty text and one with only whitespace', () => {
    const drawing = drawingOf([
      text('empty', ''),
      text('blank', '  \n\t '),
      text('real', '  padded  '),
    ]);
    const found = drawnTexts(drawing);
    expect(found.map((t) => t.nodeId)).toEqual(['real']);
    expect(found[0]?.text).toBe('padded');
  });

  it('gives the texts in pre-order', () => {
    const drawing = drawingOf([
      frame('a', [text('a1', 'one'), text('a2', 'two')]),
      text('b', 'three'),
    ]);
    expect(drawnTexts(drawing).map((t) => t.nodeId)).toEqual(['a1', 'a2', 'b']);
  });
});

describe('drawingTexts', () => {
  it('maps each marking that has a drawing and skips the others', () => {
    const drawings: ComponentDrawings = new Map([
      ['M1', drawingOf([text('t', 'one')])],
      ['M2', drawingOf([])],
    ]);
    const map = drawingTexts(drawings, ['M1', 'M2', 'M3']);
    expect([...map.keys()]).toEqual(['M1', 'M2']);
    expect(map.get('M1')?.map((t) => t.text)).toEqual(['one']);
    expect(map.get('M2')).toEqual([]);
  });
});

const KINDS = {
  ui: { type: 'ui/text', values: (words: string) => ({ text: words, role: 'title' }) },
  blocks: {
    type: 'blocks/copy',
    values: (words: string) => ({ words, scale: 'big' }),
  },
} as const;
const kindOf = (lib: ScreenLibrary) => KINDS[lib.id as keyof typeof KINDS];

describe.each(SCREEN_LIBRARIES)('drawnTexts of the $id library', (lib) => {
  const rect = R(40, 60, 400, 80);

  function textsOf(density: number) {
    const kind = kindOf(lib);
    const { drawings, ids } = buildScreen(
      lib,
      [
        {
          key: 'root',
          type: `${lib.id}/${lib.rootType}`,
          rect: R(0, 0, 1280, 800),
        },
        {
          key: 'words',
          type: kind.type,
          rect,
          parent: 'root',
          values: kind.values('Welcome to the team'),
        },
      ],
      { density },
    );
    return drawnTexts(drawings.get(ids.words!)!);
  }

  it('reads the text of a component with its size and weight', () => {
    const found = textsOf(1);
    expect(found).toHaveLength(1);
    const [only] = found;
    expect(only?.text).toBe('Welcome to the team');
    expect(only?.sizes).toHaveLength(1);
    expect(only?.sizes[0]).toBeGreaterThan(0);
    expect(only?.weight).toBeGreaterThanOrEqual(100);
    expect(only?.paint[0]?.type).toBe('solid');
    expect(only?.align).toBe('start');
  });

  it('gives the box in container units: half the pixel box at density 2', () => {
    const [one] = textsOf(1);
    const [two] = textsOf(2);
    expect(one!.box.x).toBeGreaterThanOrEqual(rect.x);
    expect(one!.box.x + one!.box.width).toBeLessThanOrEqual(rect.x + rect.width + 0.001);
    expect(two!.box.x).toBeCloseTo(rect.x / 2, 3);
    expect(two!.box.width).toBeCloseTo(rect.width / 2, 3);
    expect(two!.box.y).toBeGreaterThanOrEqual(rect.y / 2);
  });
});
