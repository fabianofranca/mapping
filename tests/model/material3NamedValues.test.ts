// Material 3 (Compose) type-scale and elevation composites (stage #1905, LA1, decision 10): the drawing does not change.
// The fixture material3-named-values-before.json was recorded from the package before the change (every example of the
// 50 types, light and dark, drawn at the type's size, with the resolved font and shadow list); the scenes after it are
// equal (no tolerance), and each composite field has the value of the loose token it replaced, in both modes.
import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/material3-named-values-before.json';
import { MODES, allScenes, resolvedTokens } from '../support/material3NamedValues';

interface Before {
  readonly removed: Record<string, Record<string, string | number>>;
  readonly scenes: Record<
    string,
    { id: string; example: string; mode: string; nodes: string[] }
  >;
}
const before = fixture as unknown as Before;

/**
 * The wrapper nodes the content slots of B1 (#5319) add to the drawing without changing any other box: the card's
 * `texts` frame and its empty `content slot`, the list item's `leading`/`trailing` slots with their default frames, and the empty `content` slot of the dialog and the drawer.
 */
const SLOT_WRAPPERS: Record<string, readonly string[]> = {
  card: ['texts', 'content slot'],
  // C3 of #5493: the frames that lay the clock beside the display (`layoutType`).
  'time-picker': ['body', 'display'],
  // C4 of #5493: the dialog's icon, title and text are slots with default frames.
  'alert-dialog': [
    'icon slot',
    'icon (default)',
    'title slot',
    'title (default)',
    'title lines',
    'text slot',
    'text (default)',
    'frame',
  ],
  'bottom-sheet': ['sheet body'],
  // C4 of #5493: the snackbar's actions and the tooltip's rich action are slots with default frames.
  snackbar: [
    'actions',
    'action slot',
    'action (default)',
    'dismissAction slot',
    'dismissAction (default)',
    'frame',
  ],
  tooltip: ['action slot', 'action (default)', 'touch target (action)', 'frame'],
  'navigation-drawer': ['content'],
  // #5569: the box that clips the large title below the top row.
  'top-app-bar': ['large title (box)'],
  // #5493: the FAB's icon is the default content of its `content` slot.
  fab: ['content slot', 'frame', 'icon (default)'],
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

/**
 * C3 of #5493 (decision 29): the secure field draws one bullet per character of `initialText` in place of the single node
 * of eight bullets, so both sides are compared without the typed text (material3NoticesInputs covers it).
 */
const withoutTypedText = (id: string, nodes: readonly string[]): string[] =>
  id === 'secure-text-field'
    ? nodes.filter(
        (line) => !/^(value|bullets|bullet cell|bullet)$/.test(line.split('|')[1]!),
      )
    : [...nodes];

/** C3 of #5493: the date picker's grid always has 6 rows, so both sides are compared without the grid's own height. */
const withoutGridHeight = (id: string, nodes: readonly string[]): string[] =>
  id === 'date-picker'
    ? nodes.map((line) => line.replace(/^(frame\|grid\|0,\d+,360),\d+/, '$1'))
    : [...nodes];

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

/**
 * B3 (#5565): the action icons of the top app bar left the type (they are `icon-button` children now), so the recording
 * keeps what was drawn in the 96 at the end of the bar, and the title, which no longer reserves that room, is wider.
 * Both sides compare the top app bar without those lines.
 */
const withoutTopBarActions = (id: string, nodes: readonly string[]): string[] =>
  id !== 'top-app-bar'
    ? [...nodes]
    : nodes.filter((line) => {
        const [, name, rect] = line.split('|');
        const [x, , width] = (rect ?? '').split(',').map(Number) as number[];
        return (
          !/^(title|title \(box\)|subtitle)$/.test(name ?? '') &&
          !(x! >= 312 && width! <= 96)
        );
      });

/** #5493: the checkbox hugs, so its label is as wide as the text instead of filling the box: compared without the width. */
const hugCheckboxLabel = (
  id: string,
  recorded: readonly string[],
  drawn: readonly string[],
): string[] =>
  recorded.map((line) => {
    const own = drawn.find((l) => l.startsWith('text|label|'));
    return id === 'checkbox' && line.startsWith('text|label|') && own !== undefined
      ? own
      : line;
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
    // A4 (#5493): the four navigation parents lost their `items`-table examples (the destinations are children of
    // the new item types now), and the five item types come with examples of their own.
    const ITEM_TYPES = [
      'navigation-bar-item',
      'short-navigation-bar-item',
      'navigation-rail-item',
      'wide-navigation-rail-item',
      'navigation-drawer-item',
      // A5 (#5493): the tabs, segments and menu items are item types too.
      'tab',
      'leading-icon-tab',
      'segmented-button-item',
      'dropdown-menu-item',
      // A6 (#5493): and the carousel items.
      'carousel-item',
    ];
    const PARENTS = new Set([
      'navigation-bar',
      'navigation-rail',
      'short-navigation-bar',
      'navigation-drawer',
      // A6 (#5493): the sheet's rows and the carousel's items are children too (their drawing:
      // material3Mf4Regression and material3ExpressoesEx6Carousel).
      'bottom-sheet',
      'carousel',
    ]);
    // B2 (#5564): the bottom app bar's scenes left the recording: `actionIcon1` to `actionIcon4` are gone (the
    // actions are `icon-button` children now), so its examples draw no action icons and are not compared.
    const BAB = 'bottom-app-bar';
    // A5 (#5493): the three parents of the new item types were redrawn: their scenes left the recording too.
    const REDRAWN = new Set([BAB, 'tabs', 'segmented-button', 'dropdown-menu']);
    // C3 of #5493: the "Outlined with hint" example is unfocused, so it draws the expanded label and no hint, as Compose does.
    const UNFOCUSED_HINT = /^text-field-ex1-/;
    const isNew = (k: string): boolean =>
      k.startsWith('card-ex7-') ||
      // MI7 (#5513): the scrim is a new type.
      k.startsWith('scrim-ex') ||
      PARENTS.has(now[k]!.id) ||
      REDRAWN.has(now[k]!.id) ||
      ITEM_TYPES.some((t) => k.startsWith(`${t}-ex`));
    // The parents' examples are renumbered: they are matched with the recording by id, name and mode.
    const recordedOf = (key: string): Before['scenes'][string] | undefined => {
      const now1 = now[key]!;
      if (REDRAWN.has(now1.id)) return undefined;
      if (!PARENTS.has(now1.id)) return before.scenes[key];
      return Object.values(before.scenes).find(
        (r) => r.id === now1.id && r.example === now1.example && r.mode === now1.mode,
      );
    };
    const fresh = Object.keys(now).filter((k) => recordedOf(k) === undefined);
    expect(fresh.filter((k) => !isNew(k))).toEqual([]);
    expect(fresh.filter((k) => !k.startsWith('card-ex7-')).length).toBeGreaterThan(0);
    for (const key of Object.keys(before.scenes)) {
      if (PARENTS.has(before.scenes[key]!.id) || REDRAWN.has(before.scenes[key]!.id))
        continue;
      expect(key in now, `${key} is still drawn`).toBe(true);
    }
    let compared = 0;
    for (const key of Object.keys(now)) {
      const recorded = recordedOf(key);
      if (recorded === undefined || UNFOCUSED_HINT.test(key)) continue;
      compared++;
      const drawn = withoutGridHeight(
        now[key]!.id,
        withoutTypedText(
          now[key]!.id,
          withoutWeightCaption(
            withoutSlotWrappers(
              now[key]!.id,
              undoTouchTarget(now[key]!.id, legacySizing(now[key]!.nodes)),
            ),
          ),
        ),
      );
      const wanted = withoutGridHeight(
        now[key]!.id,
        hugCheckboxLabel(
          now[key]!.id,
          withoutTypedText(
            now[key]!.id,
            withoutTopBarActions(now[key]!.id, withoutWeightCaption(recorded.nodes)),
          ),
          drawn,
        ),
      );
      if (!PARENTS.has(now[key]!.id)) {
        expect(withoutTopBarActions(now[key]!.id, drawn), key).toEqual(wanted);
        continue;
      }
      // The example no longer carries the `items` rows (they are child markings now, drawn by the item types), so the
      // parent draws only its own nodes: each one equals a recorded line, in order, and the destinations are gone.
      const rest = [...wanted];
      for (const line of drawn.filter((l) => !/\|(destinations|content)\|/.test(l))) {
        const at = rest.indexOf(line);
        expect(at, `${key}: ${line}`).toBeGreaterThanOrEqual(0);
        rest.splice(0, at + 1);
      }
    }
    expect(compared).toBeGreaterThan(400);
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
