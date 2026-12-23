// SL7 of #1080 (decision 17): without child markings the six types that gain named slots draw exactly as
// before. The reference was recorded from the library of the previous version (see
// `tests/support/material3SlotsReference.ts`) and is not updated: the `fallback` is today's drawing.
// One exception (stage #2121, HB2): the two hashes of `top-app-bar/small-empty` (the default title "Title") moved when the
// server began to shape with HarfBuzz, which applies the font's `Ti` pair kerning (-0.82 px at 22 px) that `opentype.js`
// 2.0.0 did not. The advance and the outline of every glyph are the same; only the position of what follows `T` changed,
// towards what Chromium draws.
// Second exception (stage #2121, HB3, authorized by the owner): the ten hashes of the five `swipe-to-dismiss` cases moved when
// letter-spaced text began to be shaped as a whole (its `body-large` tracking is 0.5): the kerned pairs `Te` of "Team meeting"
// and `To` of "Today, 2 pm" are narrower (102.27 → 100.49 and 88.93 → 85.97 px at 16 px), as Chromium lays them out
// (`tests/e2e/shapingParity.spec.ts`). The glyphs are the same.
// Third exception (B2 of #5319, decision 17, the owner's choice P5): the two hashes of `alert-dialog/empty` moved because
// a dialog with no title, text or confirm button now draws its hints ("Title", "Supporting text", "Confirm", in
// `on-surface-variant`); every dialog with a value draws as before.
// Fourth exception (A2 of #5441, decision 15): the sixteen hashes of the eight `switch` cases moved because the switch lays
// out 48 tall (Compose's `minimumInteractiveComponentSize`) and draws its 52 × 32 visible switch centered: the image is
// 200 × 48 (it was 200 × 32) and the switch moved 8 px down; the track, handle and colors are the same.
// Fifth exception (CL1.6 of #5658): the eight hashes of the four `bottom-app-bar` cases with actions (`preview`, `one`,
// `four`, `four-fab`) moved because an empty `vertical` now anchors the actions' `bottom` at 4, like `vertical` 4: the actions
// are centered in the 80 px bar (2 px higher); the sizes and colors are the same.
// Sixth exception (B2 of #5493, decision 23): the four `bottom-app-bar` cases with actions (`preview`, `one`, `four`,
// `four-fab`) left the reference because `actionIcon1` to `actionIcon4` no longer exist: the actions are now `icon-button`
// children of the `actions` slot, and these cases draw the bar alone. The other cases of the six types draw as before.
// Seventh exception (B3 of #5493): the five `top-app-bar` cases with actions left the reference for the same reason
// (`actionIcon1` and `actionIcon2` are `icon-button` children now).
// Eighth exception (C2 of #5493): the `top-app-bar/subtitle` case left the reference with the `subtitle` field.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CASES,
  SLOT_TYPES,
  rasterOfKey,
  referenceKeys,
} from '../support/material3SlotsReference';
import { createRaster } from '../../mcp/image/raster';
import { paintScene } from '../../mcp/image/sceneRaster';
import { createFontBook, measurerFor } from '../../mcp/image/textMeasurer';
import { drawWithItems } from '../model/material3Children';

const reference = JSON.parse(
  readFileSync(join(__dirname, '../fixtures/material3-slots-before.json'), 'utf8'),
) as Record<string, string>;

const MOVED_TO_CHILDREN = new Set([
  'bottom-app-bar/preview',
  'bottom-app-bar/one',
  'bottom-app-bar/four',
  'bottom-app-bar/four-fab',
  'top-app-bar/small-full',
  'top-app-bar/center-full',
  'top-app-bar/center-one',
  'top-app-bar/medium-full',
  'top-app-bar/large-full',
  // C4 of #5493: the collapsed standard sheet is only `sheetPeekHeight` high.
  'bottom-sheet/standard',
]);
const inReference = (key: string): boolean =>
  !MOVED_TO_CHILDREN.has(key.split('/').slice(0, 2).join('/'));

const book = createFontBook();
const measure = measurerFor(book);

/** `rasterKey` of the sheet with its rows as children: the parent and the children painted as one scene. */
function rasterOfSheet(values: Record<string, unknown>, mode: 'light' | 'dark'): string {
  const { root } = drawWithItems(
    'bottom-sheet',
    values,
    mode,
    { width: 412, height: null },
    measure,
  );
  const size = { width: root.width, height: root.height };
  const raster = createRaster(size.width, size.height);
  raster.data.fill(255);
  paintScene(raster, [{ root }], measure, {
    scaleX: 1,
    scaleY: 1,
    clip: { x: 0, y: 0, ...size },
    fonts: book,
  });
  const hash = createHash('sha1').update(raster.data).digest('hex');
  return `${size.width}x${size.height}:${hash}`;
}

describe('the six slot types without children draw as the previous version (raster, no reference update)', () => {
  it('the reference covers every case of the six types, in light and dark', () => {
    expect(Object.keys(reference).sort()).toEqual(referenceKeys().sort());
    expect(referenceKeys().filter((k) => !inReference(k))).toHaveLength(20);
    for (const id of SLOT_TYPES)
      // the drawer keeps three cases since A4 (#5493) (its `items` case moved to the item type)
      expect(Object.keys(CASES[id]).length).toBeGreaterThanOrEqual(3);
  });

  for (const id of SLOT_TYPES) {
    it.each(Object.keys(CASES[id]))(`${id}: %s, light and dark`, (name) => {
      for (const mode of ['light', 'dark'] as const) {
        const key = `${id}/${name}/${mode}`;
        if (!inReference(key)) continue;
        // A6 of #5493: the rows of the bottom sheet are `list-item` children; the reference (the table's drawing) stays.
        const rows = CASES[id][name]!['items'] !== undefined && id === 'bottom-sheet';
        const got = rows ? rasterOfSheet(CASES[id][name]!, mode) : rasterOfKey(key);
        expect(got, key).toBe(reference[key]);
      }
    });
  }
});
