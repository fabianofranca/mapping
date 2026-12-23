// A2 (#5504, stage #5492): Material 3's `surface` draws Compose's tonal overlay by `$ln` and the
// `badge` root anchor offset follows `content`.
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { componentAnchorDefaults } from '../../src/model/components/anchor';
import { files, drawIn, spec } from '../support/material3Library';

const catalog = buildCatalog(files);

/** Compose's `surfaceColorAtElevation` opacity: `(4.5 × ln(dp + 1) + 2) / 100`. */
const composeOpacity = (dp: number): number => (4.5 * Math.log(dp + 1) + 2) / 100;

function overlayOpacity(tonalElevation: number | undefined): number | undefined {
  const entry = findEntry(catalog, 'surface')!;
  const values = tonalElevation === undefined ? {} : { tonalElevation };
  const drawn = drawIn(catalog, entry, { color: 'surface', ...values }, 'light');
  const node = drawn.root.children.find((c) => c.name === 'tonal elevation');
  if (node === undefined) return undefined;
  return node.visible === false ? 0 : (node.opacity ?? 1);
}

describe('surface: the tonal overlay is Compose’s formula', () => {
  for (const dp of [1, 3, 12, 15]) {
    it(`${dp} dp draws ${composeOpacity(dp).toFixed(4)}`, () => {
      expect(overlayOpacity(dp)).toBeCloseTo(composeOpacity(dp), 4);
    });
  }

  it('draws none when empty or 0', () => {
    expect(overlayOpacity(undefined)).toBe(0);
    expect(overlayOpacity(0)).toBe(0);
  });

  it('the component has no `$switch` table over tonalElevation', () => {
    const file = findEntry(catalog, 'surface')!.component!;
    const text = JSON.stringify(file.template);
    expect(text).not.toMatch(/"\$switch":"tonalElevation"/);
    expect(text).toContain('"$ln"');
  });
});

describe('badge: the anchor offset follows `content`', () => {
  const file = () => findEntry(catalog, 'badge')!.component!;
  const offset = (values: Record<string, string>) =>
    componentAnchorDefaults(file(), 1, values).offset;

  it('with content (the counter): main −12, cross −2', () => {
    expect(offset({ content: '3' })).toEqual({ main: -12, cross: -2 });
  });
  it('without content (the dot): main −6, cross 0', () => {
    expect(offset({})).toEqual({ main: -6, cross: 0 });
  });
});

describe('Material 3 notices of A2', () => {
  const text = JSON.stringify(spec);
  it('notice 3 (the tonal table) is gone', () => {
    expect(text).not.toContain('the tonal overlay is tabled');
  });
  // C4 (#5571): the badge notice is gone, the anchor offsets already follow `BadgedBox`.
  it('notice 86 is gone', () => {
    expect(text).not.toContain('for the `large` counter declare offset main -12');
    expect(text).not.toContain('compose: `BadgedBox` is not drawn');
  });
});
