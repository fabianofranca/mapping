// Stage #5492, phase F2 (decisions 45 to 48), group A: the visual fields of scaffold, surface, lazy-column, lazy-row,
// lazy-vertical-grid, horizontal-pager, text and image change the drawing the way Compose's do when filled, and change
// nothing when empty (an empty field draws exactly as before the field was drawn).
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { findSlot, resolveSlotLayout } from '../../src/model/components/arrange';
import type { SceneNode, TextNode } from '../../src/model/components/scene';
import { defaultValues } from '../../src/model/libraryDrawing';
import { drawIn, files, findText, plainTokens } from '../support/material3Library';

const catalog = buildCatalog(files);
type Mode = 'light' | 'dark';
type Values = Record<string, string | number>;
const MODES: readonly Mode[] = ['light', 'dark'];

function entryOf(id: string) {
  const entry = findEntry(catalog, id);
  if (entry === undefined || entry.component === null) throw new Error(`missing ${id}`);
  return entry;
}
const draw = (id: string, values: Values, mode: Mode = 'light') =>
  drawIn(catalog, entryOf(id), values as never, mode);
const tokenIn = (name: string, mode: Mode): string =>
  (plainTokens[name] as Record<Mode, string>)[mode];
const provided = (id: string, values: Values, mode: Mode = 'light') =>
  draw(id, values, mode).provides?.['content-color'];

function slotLayout(id: string, values: Values) {
  const e = entryOf(id);
  const slot = findSlot(e.component!)!;
  return resolveSlotLayout(slot, { ...defaultValues(e.type), ...values });
}

function textNodeOf(values: Values, mode: Mode = 'light'): TextNode {
  const node = findText(draw('text', { text: 'Hello', ...values }, mode).root);
  if (node === undefined) throw new Error('no text node');
  return node;
}

function collect(node: SceneNode, out: SceneNode[] = []): SceneNode[] {
  out.push(node);
  if ('children' in node) for (const child of node.children) collect(child, out);
  return out;
}

describe('F2 group A: scaffold.contentColor', () => {
  it.each(MODES)('filled, it wins over contentColorFor(containerColor) (%s)', (mode) => {
    expect(
      provided('scaffold', { containerColor: 'primary', contentColor: 'tertiary' }, mode),
    ).toBe(tokenIn('tertiary', mode));
    expect(provided('scaffold', { contentColor: 'onSurfaceVariant' }, mode)).toBe(
      tokenIn('on-surface-variant', mode),
    );
  });

  it.each(MODES)(
    'empty, the provided color is the contentColorFor, as before (%s)',
    (mode) => {
      expect(provided('scaffold', { containerColor: 'primary' }, mode)).toBe(
        tokenIn('on-primary', mode),
      );
      expect(provided('scaffold', {}, mode)).toBe(tokenIn('on-background', mode));
      // filled with what the contentColorFor gives = the same drawing as empty
      expect(
        draw('scaffold', { containerColor: 'primary', contentColor: 'onPrimary' }, mode),
      ).toEqual(draw('scaffold', { containerColor: 'primary' }, mode));
    },
  );
});

describe('F2 group A: surface.contentColor and contentColorCustom', () => {
  it.each(MODES)('filled, it wins over contentColorFor(color) (%s)', (mode) => {
    expect(
      provided('surface', { color: 'primary', contentColor: 'secondary' }, mode),
    ).toBe(tokenIn('secondary', mode));
  });

  it.each(MODES)('custom reads contentColorCustom (%s)', (mode) => {
    expect(
      provided(
        'surface',
        { color: 'primary', contentColor: 'custom', contentColorCustom: '#112233' },
        mode,
      ),
    ).toBe('#112233');
  });

  it.each(MODES)(
    'empty, the provided color is the contentColorFor, as before (%s)',
    (mode) => {
      expect(provided('surface', { color: 'primary' }, mode)).toBe(
        tokenIn('on-primary', mode),
      );
      expect(provided('surface', {}, mode)).toBe(tokenIn('on-surface', mode));
      // a custom color without a contentColor does nothing
      expect(
        draw('surface', { color: 'primary', contentColorCustom: '#112233' }, mode),
      ).toEqual(draw('surface', { color: 'primary' }, mode));
      expect(
        draw('surface', { color: 'primary', contentColor: 'onPrimary' }, mode),
      ).toEqual(draw('surface', { color: 'primary' }, mode));
    },
  );
});

describe('F2 group A: horizontal and vertical (PaddingValues) of the lazy lists and the pager', () => {
  const ids = ['lazy-column', 'lazy-row', 'lazy-vertical-grid', 'horizontal-pager'];
  it.each(ids)(
    '%s: each side is its field when filled and contentPadding otherwise',
    (id) => {
      expect(slotLayout(id, { contentPadding: 16, horizontal: 24 }).padding).toEqual({
        top: 16,
        right: 24,
        bottom: 16,
        left: 24,
      });
      expect(slotLayout(id, { contentPadding: 16, vertical: 4 }).padding).toEqual({
        top: 4,
        right: 16,
        bottom: 4,
        left: 16,
      });
      expect(slotLayout(id, { horizontal: 12, vertical: 6 }).padding).toEqual({
        top: 6,
        right: 12,
        bottom: 6,
        left: 12,
      });
      // an explicit 0 is a value, not empty
      expect(slotLayout(id, { contentPadding: 16, horizontal: 0 }).padding).toEqual({
        top: 16,
        right: 0,
        bottom: 16,
        left: 0,
      });
    },
  );

  it.each(ids)(
    '%s: empty, the padding is the contentPadding (default 0), as before',
    (id) => {
      expect(slotLayout(id, { contentPadding: 16 }).padding).toEqual({
        top: 16,
        right: 16,
        bottom: 16,
        left: 16,
      });
      expect(
        slotLayout(id, { contentPadding: 16, horizontal: 16, vertical: 16 }).padding,
      ).toEqual(slotLayout(id, { contentPadding: 16 }).padding);
    },
  );
});

describe('F2 group A: lazy-vertical-grid.reverseLayout', () => {
  it('true reverses the slot layout and false/empty does not', () => {
    expect(slotLayout('lazy-vertical-grid', { reverseLayout: 'true' }).reverse).toBe(
      true,
    );
    expect(slotLayout('lazy-vertical-grid', { reverseLayout: 'false' }).reverse).toBe(
      false,
    );
    expect(slotLayout('lazy-vertical-grid', {}).reverse).toBe(false);
    expect(slotLayout('lazy-vertical-grid', { reverseLayout: 'true' }).type).toBe('grid');
  });
});

describe('F2 group A: image.alpha', () => {
  const pictureNodes = (values: Values) =>
    collect(draw('image', { url: 'https://example.com/a.png', ...values }).root).filter(
      (n) => n.visible && n.name.startsWith('image '),
    );

  it.each(['Crop', 'Fit', 'FillBounds', 'FillWidth', 'FillHeight', 'Inside', 'None'])(
    'filled, the picture node of %s takes the opacity (clamped to 0..1)',
    (contentScale) => {
      const nodes = pictureNodes({ contentScale, alpha: 0.4 });
      expect(nodes).toHaveLength(1);
      expect(nodes[0]!.opacity).toBeCloseTo(0.4);
      expect(pictureNodes({ contentScale, alpha: 3 })[0]!.opacity).toBe(1);
      expect(pictureNodes({ contentScale, alpha: -1 })[0]!.opacity).toBe(0);
    },
  );

  it('empty, the opacity is 1 and the drawing equals alpha 1', () => {
    expect(pictureNodes({ contentScale: 'Crop' })[0]!.opacity).toBe(1);
    for (const mode of MODES)
      expect(draw('image', { url: 'https://example.com/a.png', alpha: 1 }, mode)).toEqual(
        draw('image', { url: 'https://example.com/a.png' }, mode),
      );
  });
});

describe('F2 group A: text.fontSize, letterSpacing, lineHeight, softWrap and minLines', () => {
  it('fontSize sets the font size', () => {
    expect(textNodeOf({ style: 'headlineMedium', fontSize: 40 }).style.fontSize).toBe(40);
  });
  it('letterSpacing sets the tracking (0 is a value)', () => {
    expect(textNodeOf({ style: 'bodyLarge', letterSpacing: 3 }).style.letterSpacing).toBe(
      3,
    );
    expect(
      textNodeOf({ style: 'bodyLarge', letterSpacing: 0 }).style.letterSpacing ?? 0,
    ).toBe(0);
  });
  it('lineHeight sets the line height', () => {
    expect(textNodeOf({ style: 'bodyLarge', lineHeight: 40 }).style.lineHeight).toBe(40);
  });
  it('softWrap false lays the text on one line without wrapping', () => {
    expect(textNodeOf({ softWrap: 'false' }).style.wrap).toBe('none');
    expect(textNodeOf({ softWrap: 'true' }).style.wrap).toBeUndefined();
  });
  it('minLines reserves at least that many lines of height', () => {
    const one = textNodeOf({ style: 'bodyLarge', minLines: 1 });
    const three = textNodeOf({ style: 'bodyLarge', minLines: 3 });
    const lineHeight = one.style.lineHeight ?? 0;
    expect(lineHeight).toBeGreaterThan(0);
    expect(three.height).toBeGreaterThanOrEqual(3 * lineHeight - 0.01);
    expect(one.height).toBeLessThan(2 * lineHeight);
    // the reserve follows a filled lineHeight and fontSize
    const taller = textNodeOf({ style: 'bodyLarge', minLines: 2, lineHeight: 50 });
    expect(taller.height).toBeGreaterThanOrEqual(100 - 0.01);
  });

  it.each(MODES)('empty, the text draws as before for every style (%s)', (mode) => {
    const styles = [
      'displayLarge',
      'headlineMedium',
      'titleSmall',
      'bodyLarge',
      'bodySmall',
      'labelMedium',
    ];
    for (const style of styles) {
      const base = textNodeOf({ style }, mode);
      // the explicit equivalents (the token values) draw the same node
      const tokenName = style.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      const explicit = textNodeOf(
        {
          style,
          fontSize: Number((plainTokens[tokenName] as Record<string, number>).size),
          letterSpacing: Number(
            (plainTokens[tokenName] as Record<string, number>).letterSpacing,
          ),
          lineHeight: Number(
            (plainTokens[tokenName] as Record<string, number>).lineHeight,
          ),
          softWrap: 'true',
          minLines: 1,
        },
        mode,
      );
      expect(explicit, style).toEqual(base);
    }
  });
});
