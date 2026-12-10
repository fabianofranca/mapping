import { describe, expect, it } from 'vitest';
import type { ComponentDrawing } from '../../../../src/model';
import {
  backdropReader,
  outerBackdropReader,
} from '../../../../src/model/design/audit/backdrop';
import { drawnTexts } from '../../../../src/model/design/audit/texts';
import {
  R,
  drawingOf,
  ellipse,
  frame,
  gradient,
  image,
  rect,
  slotNode,
  solid,
  text,
} from './scenes';

// What is painted under the center of a text (stage #3587, decision 16): its own scene, then each ancestor's scene
// up to the slot that holds the child, then the container's background.

const WHITE = { r: 255, g: 255, b: 255 };

/** The reader of a set of drawings; `parents` maps a marking to the marking that holds it. */
function reader(
  drawings: readonly ComponentDrawing[],
  parents: Readonly<Record<string, string>> = {},
  background: string | null = '#ffffff',
) {
  const map = new Map(drawings.map((d) => [d.markingId, d]));
  return backdropReader({
    drawings: map,
    parentOf: (id) => parents[id],
    containerBackground: background,
  });
}

/** The backdrop under the first text of a drawing. */
function under(
  drawing: ComponentDrawing,
  read = reader([drawing]),
): ReturnType<ReturnType<typeof reader>> {
  return read(drawing.markingId, drawnTexts(drawing)[0]!);
}

describe('the backdrop of a text', () => {
  it("is the container's background when nothing is painted under the text", () => {
    const d = drawingOf('M1', [text('t', 'Hi')]);
    expect(under(d).backdrop).toEqual({ known: true, color: WHITE });
  });

  it('is unknown when the container has a file image (no background color)', () => {
    const d = drawingOf('M1', [text('t', 'Hi')]);
    expect(under(d, reader([d], {}, null)).backdrop).toEqual({ known: false });
  });

  it('is the solid fill of a shape drawn before the text that covers its center', () => {
    const d = drawingOf('M1', [
      rect('bg', { size: [200, 100], fills: [solid('#102030')] }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: true, color: { r: 16, g: 32, b: 48 } });
  });

  it('ignores a shape drawn after the text', () => {
    const d = drawingOf('M1', [
      text('t', 'Hi', { at: [10, 10] }),
      rect('later', { size: [200, 100], fills: [solid('#102030')] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: true, color: WHITE });
  });

  it('ignores a shape that does not cover the center of the text box', () => {
    const d = drawingOf('M1', [
      rect('bg', { at: [100, 0], size: [100, 100], fills: [solid('#102030')] }),
      text('t', 'Hi', { at: [0, 0], size: [40, 20] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: true, color: WHITE });
  });

  it('does not count a rounded shape whose corner leaves the center out', () => {
    // The text box is a 20 x 20 square in the corner of a 100 x 100 shape with radius 50: its center (10, 10) is
    // outside the quarter circle.
    const d = drawingOf('M1', [
      rect('pill', { size: [100, 100], radius: 50, fills: [solid('#102030')] }),
      text('t', 'Hi', { at: [0, 0], size: [20, 20] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: true, color: WHITE });
  });

  it('counts a rounded shape that covers the center', () => {
    const d = drawingOf('M1', [
      rect('pill', { size: [100, 100], radius: 50, fills: [solid('#102030')] }),
      text('t', 'Hi', { at: [30, 40], size: [40, 20] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: true, color: { r: 16, g: 32, b: 48 } });
  });

  it('reads an ellipse by its outline', () => {
    const inside = drawingOf('M1', [
      ellipse('e', { size: [100, 100], fills: [solid('#102030')] }),
      text('t', 'Hi', { at: [30, 40], size: [40, 20] }),
    ]);
    const corner = drawingOf('M2', [
      ellipse('e', { size: [100, 100], fills: [solid('#102030')] }),
      text('t', 'Hi', { at: [0, 0], size: [20, 20] }),
    ]);
    expect(under(inside).backdrop).toEqual({
      known: true,
      color: { r: 16, g: 32, b: 48 },
    });
    expect(under(corner).backdrop).toEqual({ known: true, color: WHITE });
  });

  it('puts a later shape over an earlier one and composites a translucent one over what is below', () => {
    const d = drawingOf('M1', [
      rect('a', { size: [200, 100], fills: [solid('#000000')] }),
      rect('b', { size: [200, 100], fills: [solid('#ffffff', 0.5)] }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: true, color: { r: 128, g: 128, b: 128 } });
  });

  it('multiplies the opacity of the node and of its ancestors into the paint', () => {
    const d = drawingOf('M1', [
      frame(
        'f',
        [rect('bg', { size: [200, 100], fills: [solid('#000000')], opacity: 0.5 })],
        {
          opacity: 0.5,
        },
      ),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    // 0.25 of black over white.
    expect(under(d).backdrop).toEqual({ known: true, color: { r: 191, g: 191, b: 191 } });
  });

  it('skips a hidden shape and the shapes of a frame that clips the center away', () => {
    const d = drawingOf('M1', [
      rect('hidden', { size: [200, 100], fills: [solid('#000000')], visible: false }),
      frame(
        'clipped',
        [rect('bg', { at: [0, 0], size: [200, 100], fills: [solid('#102030')] })],
        { at: [150, 0], size: [50, 100], clip: true },
      ),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: true, color: WHITE });
  });

  it('is unknown under a gradient with nothing opaque above it', () => {
    const d = drawingOf('M1', [
      rect('g', { size: [200, 100], fills: [gradient('#000000', '#ffffff')] }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: false });
  });

  it('is unknown under an image, and under a shape with a blend mode other than normal', () => {
    const photo = drawingOf('M1', [
      rect('p', { size: [200, 100], fills: [image] }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    const blended = drawingOf('M2', [
      rect('b', { size: [200, 100], fills: [solid('#102030')], blendMode: 'multiply' }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    expect(under(photo).backdrop).toEqual({ known: false });
    expect(under(blended).backdrop).toEqual({ known: false });
  });

  it('is unknown for a text drawn with a blend mode, on itself or on an ancestor', () => {
    const own = drawingOf('M1', [
      text('t', 'Hi', { at: [10, 10], blendMode: 'difference' }),
    ]);
    const inherited = drawingOf('M2', [
      frame('f', [text('t', 'Hi', { at: [10, 10] })], { blendMode: 'screen' }),
    ]);
    expect(under(own).backdrop).toEqual({ known: false });
    expect(under(inherited).backdrop).toEqual({ known: false });
  });

  it('is unknown under a fill the reader does not understand, but not under `none` or `transparent`', () => {
    const named = drawingOf('M1', [
      rect('bg', { size: [200, 100], fills: [solid('white')] }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    const nothing = drawingOf('M2', [
      rect('a', { size: [200, 100], fills: [solid('none'), solid('transparent')] }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    expect(under(named).backdrop).toEqual({ known: false });
    expect(under(nothing).backdrop).toEqual({ known: true, color: WHITE });
  });

  it('still reads the opacity of a text whose center a clipping frame leaves outside', () => {
    const d = drawingOf('M1', [
      frame('clip', [text('t', 'Hi', { at: [60, 0], size: [100, 20], opacity: 0.4 })], {
        size: [50, 100],
        clip: true,
      }),
    ]);
    expect(under(d).opacity).toBeCloseTo(0.4, 10);
  });

  it('is known when an opaque shape sits above the gradient', () => {
    const d = drawingOf('M1', [
      rect('g', { size: [200, 100], fills: [gradient('#000000', '#ffffff')] }),
      rect('chip', { size: [200, 100], fills: [solid('#102030')] }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: true, color: { r: 16, g: 32, b: 48 } });
  });

  it('is unknown when a translucent shape sits above the gradient', () => {
    const d = drawingOf('M1', [
      rect('g', { size: [200, 100], fills: [gradient('#000000', '#ffffff')] }),
      rect('veil', { size: [200, 100], fills: [solid('#ffffff', 0.5)] }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: false });
  });

  it('reads the fills of one node from the first to the last', () => {
    const d = drawingOf('M1', [
      rect('two', {
        size: [200, 100],
        fills: [gradient('#000000', '#ffffff'), solid('#102030')],
      }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    expect(under(d).backdrop).toEqual({ known: true, color: { r: 16, g: 32, b: 48 } });
  });
});

describe('the backdrop through the ancestor markings', () => {
  const parentScene = (slot: string | undefined, before: boolean) =>
    drawingOf(
      'P',
      [
        rect('card', { size: [200, 100], fills: [solid('#204060')] }),
        slotNode('slot', slot, { size: [200, 100] }),
        rect('after', { size: [200, 100], fills: [solid('#ff0000')] }),
      ],
      R(0, 0, 200, 100),
      new Map(before ? [['C', slot ?? '']] : []),
    );

  it('reads the parent scene up to the slot that holds the child (the shapes after the slot do not count)', () => {
    const parent = parentScene('body', true);
    const child = drawingOf('C', [text('t', 'Hi', { at: [10, 10] })], R(0, 0, 200, 100));
    const read = reader([parent, child], { C: 'P' });
    expect(under(child, read).backdrop).toEqual({
      known: true,
      color: { r: 32, g: 64, b: 96 },
    });
  });

  it('matches the only slot of a component that declares no id by the empty key', () => {
    const parent = parentScene(undefined, true);
    const child = drawingOf('C', [text('t', 'Hi', { at: [10, 10] })]);
    const read = reader([parent, child], { C: 'P' });
    expect(under(child, read).backdrop).toEqual({
      known: true,
      color: { r: 32, g: 64, b: 96 },
    });
  });

  it("puts the child's own shapes over the parent's", () => {
    const parent = parentScene('body', true);
    const child = drawingOf('C', [
      rect('own', { size: [200, 100], fills: [solid('#ffff00')] }),
      text('t', 'Hi', { at: [10, 10] }),
    ]);
    const read = reader([parent, child], { C: 'P' });
    expect(under(child, read).backdrop).toEqual({
      known: true,
      color: { r: 255, g: 255, b: 0 },
    });
  });

  it("goes up through every ancestor to the container's background", () => {
    const grand = drawingOf(
      'G',
      [rect('bg', { size: [200, 100], fills: [solid('#000000')] }), slotNode('s', 'a')],
      R(0, 0, 200, 100),
      new Map([['P', 'a']]),
    );
    const parent = drawingOf(
      'P',
      [
        rect('veil', { size: [200, 100], fills: [solid('#ffffff', 0.5)] }),
        slotNode('s', 'b'),
      ],
      R(0, 0, 200, 100),
      new Map([['C', 'b']]),
    );
    const child = drawingOf('C', [text('t', 'Hi', { at: [10, 10] })]);
    const read = reader([grand, parent, child], { C: 'P', P: 'G' });
    expect(under(child, read).backdrop).toEqual({
      known: true,
      color: { r: 128, g: 128, b: 128 },
    });
  });

  it('is unknown when the parent paints a gradient before the slot and nothing opaque is above it', () => {
    const parent = drawingOf(
      'P',
      [
        rect('g', { size: [200, 100], fills: [gradient('#000000', '#ffffff')] }),
        slotNode('s', 'body'),
      ],
      R(0, 0, 200, 100),
      new Map([['C', 'body']]),
    );
    const child = drawingOf('C', [text('t', 'Hi', { at: [10, 10] })]);
    const read = reader([parent, child], { C: 'P' });
    expect(under(child, read).backdrop).toEqual({ known: false });
  });

  it('gives the opacity the slot and its ancestors put on the child', () => {
    const parent = drawingOf(
      'P',
      [frame('f', [slotNode('s', 'body')], { opacity: 0.5 })],
      R(0, 0, 200, 100),
      new Map([['C', 'body']]),
    );
    const child = drawingOf('C', [text('t', 'Hi', { at: [10, 10], opacity: 0.5 })]);
    const read = reader([parent, child], { C: 'P' });
    expect(under(child, read).opacity).toBeCloseTo(0.25, 10);
  });
});

describe('the outer backdrop of a marking (stage #3637, decision 15)', () => {
  const outer = (
    drawings: readonly ComponentDrawing[],
    parents: Readonly<Record<string, string>> = {},
    background: string | null = '#ffffff',
  ) =>
    outerBackdropReader({
      drawings: new Map(drawings.map((d) => [d.markingId, d])),
      parentOf: (id) => parents[id],
      containerBackground: background,
    });

  it("starts at the marking's parent: the marking's own fill is not part of it", () => {
    const parent = drawingOf(
      'P',
      [
        rect('bg', { size: [200, 100], fills: [solid('#102030')] }),
        slotNode('s', 'body'),
      ],
      R(0, 0, 200, 100),
      new Map([['C', 'body']]),
    );
    const child = drawingOf('C', [
      rect('own', { size: [200, 100], fills: [solid('#ff0000')] }),
    ]);
    const read = outer([parent, child], { C: 'P' });
    expect(read('C', { x: 100, y: 50 }).backdrop).toEqual({
      known: true,
      color: { r: 16, g: 32, b: 48 },
    });
  });

  it("is the container's background for a marking with no parent", () => {
    const d = drawingOf('M', [
      rect('own', { size: [200, 100], fills: [solid('#ff0000')] }),
    ]);
    expect(outer([d])('M', { x: 10, y: 10 }).backdrop).toEqual({
      known: true,
      color: WHITE,
    });
  });

  it('is unknown under a file image and over a gradient of the parent', () => {
    const d = drawingOf('M', []);
    expect(outer([d], {}, null)('M', { x: 10, y: 10 }).backdrop).toEqual({
      known: false,
    });
    const parent = drawingOf(
      'P',
      [
        rect('g', { size: [200, 100], fills: [gradient('#000000', '#ffffff')] }),
        slotNode('s', 'body'),
      ],
      R(0, 0, 200, 100),
      new Map([['C', 'body']]),
    );
    const child = drawingOf('C', []);
    expect(outer([parent, child], { C: 'P' })('C', { x: 10, y: 10 }).backdrop).toEqual({
      known: false,
    });
  });

  it("gives the opacity that reaches the marking's scene from its parents", () => {
    const parent = drawingOf(
      'P',
      [frame('f', [slotNode('s', 'body')], { opacity: 0.5 })],
      R(0, 0, 200, 100),
      new Map([['C', 'body']]),
    );
    const child = drawingOf('C', []);
    expect(outer([parent, child], { C: 'P' })('C', { x: 10, y: 10 }).opacity).toBeCloseTo(
      0.5,
      10,
    );
  });
});
