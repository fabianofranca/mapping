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
    expect(Object.keys(now)).toEqual(Object.keys(before.scenes));
    for (const [key, recorded] of Object.entries(before.scenes)) {
      expect(withoutSlotWrappers(now[key]!.id, now[key]!.nodes), key).toEqual(
        recorded.nodes,
      );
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
