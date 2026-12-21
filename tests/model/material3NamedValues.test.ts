// Material 3 (Compose) type-scale and elevation composites (stage #1905, LA1, decision 10): the drawing does not change.
// The fixture material3-named-values-before.json was recorded from the package before the change (every example of the
// 50 types, light and dark, drawn at the type's size, with the resolved font and shadow list); the scenes after it are
// equal (no tolerance), and each composite field has the value of the loose token it replaced, in both modes.
import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/material3-named-values-before.json';
import { MODES, allScenes, resolvedTokens } from '../support/material3NamedValues';

interface Before {
  readonly removed: Record<string, Record<string, string | number>>;
  readonly scenes: Record<string, { nodes: string[] }>;
}
const before = fixture as unknown as Before;

/**
 * The wrapper nodes the content slots of B1 (#5319) add to the drawing without changing any other box: the card's
 * `texts` frame and its empty `content slot`, the list item's `leading`/`trailing` slots with their default frames, and the empty `content` slot of the dialog and the drawer.
 */
const SLOT_WRAPPERS: Record<string, readonly string[]> = {
  card: ['texts', 'content slot'],
  'alert-dialog': ['content'],
  'navigation-drawer': ['content'],
  'list-item': [
    'leading',
    'leading (default)',
    'trailing',
    'trailing (default)',
    'frame',
  ],
};

const withoutSlotWrappers = (id: string, nodes: readonly string[]): string[] =>
  nodes.filter((line) => !(SLOT_WRAPPERS[id] ?? []).includes(line.split('|')[1] ?? ''));

/** The sizing words the labels of the recorded scenes carry: `fill` is `fillMaxWidth`/`fillMaxHeight` since the rename (#5493). */
const legacySizing = (nodes: readonly string[]): string[] =>
  nodes.map((line) => line.replace(/fillMax(?:Width|Height)/g, 'fill'));

/**
 * The `measurements` caption of a spacer no longer ends with `· weight N` (the weight left the type for the marking, #5493), so
 * its text and the width of its centered box differ from the recording: both sides compare it without them.
 */
const withoutWeightCaption = (nodes: readonly string[]): string[] =>
  nodes.map((line) => {
    const parts = line.split('|');
    if (parts[1] !== 'measurements') return line;
    parts[2] = '';
    return parts.join('|').replace(/ · weight \d+/, '');
  });

/** A2 (#5441): the old height of each control that now lays out at 48, with the old root's width kept for the others. */
const TOUCH_HEIGHT: Record<string, number> = {
  button: 40,
  chip: 32,
  'icon-button': 40,
  'icon-toggle-button': 40,
  switch: 32,
  checkbox: 40,
  'radio-button': 40,
  'segmented-button': 40,
};

/** The scene as the control drew it before it laid out at 48: no `visible` wrapper, the old root height, what was centered in the 48 moved back. */
function undoTouchTarget(id: string, nodes: readonly string[]): string[] {
  const old = TOUCH_HEIGHT[id];
  if (old === undefined) return [...nodes];
  const dy = (48 - old) / 2;
  const touchesWidth = id === 'icon-button' || id === 'icon-toggle-button';
  // A3 (#5511): the chip's 32 `visible` frame paints now; the old root painted, so hand its paint back to the root.
  const visible =
    id === 'chip' ? nodes.find((l) => l.startsWith('frame|visible|')) : undefined;
  const source =
    visible === undefined
      ? nodes
      : nodes.map((line, i) =>
          i === 0
            ? [...line.split('|').slice(0, 3), ...visible.split('|').slice(3)].join('|')
            : line,
        );
  return source
    .filter((line) => !line.startsWith('frame|visible|'))
    .map((line, i) => {
      const parts = line.split('|');
      const [x, y, w, h] = (parts[2] ?? '').split(',').map(Number) as [
        number,
        number,
        number,
        number,
      ];
      const rect =
        i === 0
          ? [x, y, touchesWidth ? old : w, old]
          : parts[1] === 'area'
            ? [x, y, w, old]
            : [touchesWidth ? x - dy : x, y - dy, w, h];
      parts[2] = rect.join(',');
      return parts.join('|');
    });
}

const SCALE_FIELDS: Record<string, string> = {
  size: 'size',
  'line-height': 'lineHeight',
  weight: 'weight',
  tracking: 'letterSpacing',
};

/** The composite slot (`name.field`) that replaces a removed loose token; none for the 11 legacy unused names. */
function slotOf(removed: string): string | undefined {
  const scale =
    /^((?:display|headline|title|body|label)-(?:large|medium|small))-(size|line-height|weight|tracking)$/.exec(
      removed,
    );
  if (scale !== null) return `${scale[1]}.${SCALE_FIELDS[scale[2]!]}`;
  const elevation = /^(elevation-[1-5]-(?:point|ambient))-(y|blur|spread)$/.exec(removed);
  return elevation === null ? undefined : `${elevation[1]}.${elevation[2]}`;
}

describe('Material 3 named values — parity with the loose tokens', () => {
  it('records the 101 removed values and the 231 examples in both modes', () => {
    expect(Object.keys(before.removed)).toHaveLength(101);
    expect(Object.keys(before.scenes)).toHaveLength(462);
  });

  it('every example draws the recorded scene, in light and dark', () => {
    const now = allScenes();
    // C1 (#5619): the card's "Disabled" example (the eighth) did not exist when the scenes were recorded.
    const added = new Set(['card-ex7-light', 'card-ex7-dark']);
    // B2 (#5564): the three scenes of the bottom app bar left the recording: `actionIcon1` to `actionIcon4` are gone
    // (the actions are `icon-button` children now), so its examples draw no action icons, and "Four actions" and
    // "One action and button" no longer exist ("Without floating button" is new).
    const dropped = new Set(
      ['light', 'dark'].flatMap((m) =>
        [0, 1, 2].map((n) => `bottom-app-bar-ex${n}-${m}`),
      ),
    );
    const newer = new Set([
      ...added,
      ...['light', 'dark'].flatMap((m) =>
        [0, 1].map((n) => `bottom-app-bar-ex${n}-${m}`),
      ),
    ]);
    expect(Object.keys(now).filter((k) => !newer.has(k))).toEqual(
      Object.keys(before.scenes).filter((k) => !dropped.has(k)),
    );
    for (const [key, recorded] of Object.entries(before.scenes)) {
      if (dropped.has(key)) continue;
      expect(
        withoutWeightCaption(
          withoutSlotWrappers(
            now[key]!.id,
            undoTouchTarget(now[key]!.id, legacySizing(now[key]!.nodes)),
          ),
        ),
        key,
      ).toEqual(withoutWeightCaption(recorded.nodes));
    }
  });

  it('each composite field equals the removed loose token, in both modes', () => {
    let checked = 0;
    for (const [name, perMode] of Object.entries(before.removed)) {
      const slot = slotOf(name);
      if (slot === undefined) continue;
      for (const mode of MODES) {
        expect(resolvedTokens(mode)[slot], `${slot} (${mode}) from ${name}`).toBe(
          perMode[mode],
        );
      }
      checked++;
    }
    expect(checked).toBe(90);
  });

  it('the elevation composites carry the shadow colors of the loose tokens', () => {
    for (const mode of MODES) {
      const table = resolvedTokens(mode);
      for (let n = 1; n <= 5; n++) {
        expect(table[`elevation-${n}-point.color`]).toBe(table['elevation-point-shadow']);
        expect(table[`elevation-${n}-ambient.color`]).toBe(
          table['elevation-ambient-shadow'],
        );
      }
    }
  });
});
