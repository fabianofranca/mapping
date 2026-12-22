// MF5 (stage #899): today's day in the `date-picker` and the variants as a field (`avatar` of the `chip`, `contentScale` of the
// `image`, `color`/`paddingStart`/`paddingEnd` of the `divider`, `trackColor`/`strokeCap` of the `progress-indicator`).
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { Spec } from '../../src/model/spec';
import { diffSpecs, missingMigrations } from '../../src/model/specVersions';
import { validateLibrary } from '../../src/model/library';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { defaultValues } from '../../src/model/libraryDrawing';
import { resolveTokens } from '../../src/model/components/tokens';
import type { SceneNode } from '../../src/model/components/scene';
import { SPEC_FILE, drawIn, files, spec, typeOf } from '../support/material3Library';

const catalog = buildCatalog(files);
type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;

function entryOf(id: string) {
  const entry = findEntry(catalog, id);
  if (entry === undefined || entry.component === null) throw new Error(`missing ${id}`);
  return entry;
}
const draw = (id: string, values: Values, mode: Mode = 'light') =>
  drawIn(catalog, entryOf(id), values as never, mode);
const tokens = (mode: Mode) => resolveTokens(catalog.library!.tokens, {}, mode);

function findAll(node: SceneNode, name: string, out: SceneNode[] = []): SceneNode[] {
  if (node.name === name) out.push(node);
  if ('children' in node) for (const child of node.children) findAll(child, name, out);
  return out;
}
const visibleOf = (root: SceneNode, name: string) =>
  findAll(root, name).filter((n) => n.visible);
/** The color of a solid fill; `#rrggbbff` (full alpha) counts as `#rrggbb`. */
const rgb = (color: string | undefined): string | undefined =>
  color !== undefined && /^#[0-9a-f]{8}$/i.test(color) && color.endsWith('ff')
    ? color.slice(0, 7)
    : color;
const solid = (paints: readonly { type: string; color?: string }[] | undefined) => {
  const first = paints?.[0];
  return first?.type === 'solid' ? rgb(first.color) : undefined;
};
/** The visible `text` nodes with the given text, in scene order. */
function texts(node: SceneNode, content: string, out: SceneNode[] = []): SceneNode[] {
  if (node.type === 'text' && node.visible && node.text === content) out.push(node);
  if ('children' in node) for (const child of node.children) texts(child, content, out);
  return out;
}
/** `x` of the node box center (the nodes here do not rotate). */
const cx = (n: SceneNode) => n.transform[4] + n.width / 2;

describe('MF5: version and additive update', () => {
  it('it stays at version 7, the new fields are optional and the update from 6 is additive', () => {
    expect(spec.version).toBeGreaterThanOrEqual(17);
    const added: [string, string[]][] = [
      ['date-picker', ['today']],
      ['chip', ['avatar']],
      ['divider', ['color', 'paddingStart', 'paddingEnd']],
      ['progress-indicator', ['trackColor', 'strokeCap']],
    ];
    const previous = JSON.parse(JSON.stringify(spec)) as Spec;
    (previous as { version: number }).version = 6;
    for (const [id, keys] of added) {
      for (const key of keys) {
        const field = typeOf(id).fields.find((f) => f.key === key);
        expect(field, `${id}.${key}`).toBeDefined();
        expect(field?.required ?? false, `${id}.${key} optional`).toBe(false);
      }
      for (const layer of previous.layers)
        for (const type of layer.annotationTypes)
          if (type.id === id)
            type.fields = type.fields.filter((f) => !keys.includes(f.key));
    }
    const changes = diffSpecs(previous, spec);
    expect(changes.filter((c) => c.kind === 'breaking')).toEqual([]);
    expect(missingMigrations(previous, spec)).toEqual([]);
    expect(validateLibrary({ files, specPath: SPEC_FILE, previous }).errors).toEqual([]);
  }, 30_000);
});

describe('MF5: today in the date-picker (decision 19)', () => {
  const base = { composable: 'DatePicker', displayedMonth: 'October 2025' };

  it('without month/year, today gets the 1 outline in primary and the number in primary', () => {
    for (const mode of ['light', 'dark'] as const) {
      const d = draw('date-picker', { ...base, selectedDay: 15, today: 22 }, mode);
      const rings = visibleOf(d.root, 'today outline');
      expect(rings).toHaveLength(1);
      const stroke = rings[0]!.stroke!;
      expect(stroke.width).toBe(1);
      expect(solid(stroke.paints)).toBe(rgb(tokens(mode)['primary'] as string));
      // The outline sits in the cell of day 22 (the columns are 48 wide): the same as the number `22`.
      const cellOf = (n: SceneNode, name: string): SceneNode | undefined =>
        n.name === name
          ? n
          : 'children' in n
            ? n.children.map((c) => cellOf(c, name)).find((x) => x !== undefined)
            : undefined;
      const cell = findAll(d.root, 'cell').find((c) =>
        findAll(c, 'today outline').some((r) => r.visible),
      )!;
      expect(texts(cell, '22').length).toBeGreaterThan(0);
      void cellOf;
      const dayCell = texts(d.root, '22');
      expect(dayCell.length).toBeGreaterThan(0);
      for (const t of dayCell)
        expect(solid(t.fills), `number 22 in ${mode}`).toBe(
          rgb(tokens(mode)['primary'] as string),
        );
      // The other numbers stay in on-surface.
      for (const t of texts(d.root, '21'))
        expect(solid(t.fills)).toBe(rgb(tokens(mode)['on-surface'] as string));
    }
  });

  it('without the field, no day gets the outline and all the numbers stay in on-surface', () => {
    const d = draw('date-picker', { ...base, selectedDay: 15 });
    expect(visibleOf(d.root, 'today outline')).toHaveLength(0);
    for (const t of texts(d.root, '22'))
      expect(solid(t.fills)).toBe(rgb(tokens('light')['on-surface'] as string));
  });

  it('today when selected counts as the selection: no outline, with the circle in primary', () => {
    const d = draw('date-picker', { ...base, selectedDay: 15, today: 15 });
    expect(visibleOf(d.root, 'today outline')).toHaveLength(0);
    expect(visibleOf(d.root, 'marked')).toHaveLength(1);
  });

  it('in the range, today when it is an end of the range counts as the selection', () => {
    const d = draw('date-picker', {
      composable: 'DateRangePicker',
      displayedMonth: 'October 2025',
      rangeStartDay: 9,
      rangeEndDay: 16,
      today: 9,
    });
    expect(visibleOf(d.root, 'today outline')).toHaveLength(0);
    const e = draw('date-picker', {
      composable: 'DateRangePicker',
      displayedMonth: 'October 2025',
      rangeStartDay: 9,
      rangeEndDay: 16,
      today: 12,
    });
    expect(visibleOf(e.root, 'today outline')).toHaveLength(1);
  });

  it('today inside the band gets the outline, but the number follows the band color (dayContentColor, DatePicker.kt 936 to 950)', () => {
    const d = draw('date-picker', {
      composable: 'DateRangePicker',
      displayedMonth: 'October 2025',
      rangeStartDay: 9,
      rangeEndDay: 16,
      today: 12,
    });
    expect(visibleOf(d.root, 'today outline')).toHaveLength(1);
    for (const t of texts(d.root, '12'))
      expect(solid(t.fills)).toBe(rgb(tokens('light')['on-surface'] as string));
  });

  it('with month and year, the outline follows the month grid and a today outside the month draws nothing', () => {
    const feb = { ...base, month: 2, year: 2026, selectedDay: 14 };
    expect(
      visibleOf(draw('date-picker', { ...feb, today: 28 }).root, 'today outline'),
    ).toHaveLength(1);
    // February 2026 has 28 days: the 30th does not exist.
    const out = draw('date-picker', { ...feb, today: 30 });
    expect(visibleOf(out.root, 'today outline')).toHaveLength(0);
    expect(out.warnings).toEqual([]);
    // February 2028 is a leap year: the 29th exists.
    const leap = { ...base, month: 2, year: 2028, selectedDay: 3 };
    expect(
      visibleOf(draw('date-picker', { ...leap, today: 29 }).root, 'today outline'),
    ).toHaveLength(1);
    // a today outside 1 to 31 also draws nothing.
    for (const today of [0, 32])
      expect(
        visibleOf(draw('date-picker', { ...feb, today }).root, 'today outline'),
      ).toHaveLength(0);
  });

  it('the code says today is not a parameter (Compose uses the device clock)', () => {
    const notes = JSON.stringify(typeOf('date-picker').code);
    expect(notes).toMatch(/today/);
    expect(notes).toMatch(/device clock/);
  });
});

describe('MF5: chip avatar (decision 20)', () => {
  const input = {
    label: 'ana@example.com',
    composable: 'InputChip',
    trailingIcon: 'Close',
    avatar: 'https://example.com/ana.png',
  };

  it('in the input, the circular 24 image opens the chip and the leading icon goes away', () => {
    const d = draw('chip', { ...input, leadingIcon: 'Home' });
    const avatars = visibleOf(d.root, 'avatar');
    expect(avatars).toHaveLength(1);
    const avatar = avatars[0]!;
    expect(avatar.width).toBe(24);
    expect(avatar.height).toBe(24);
    expect(avatar.type === 'frame' && avatar.clip).toBe(true);
    expect(avatar.type === 'frame' && avatar.cornerRadius).toBe(
      tokens('light')['corner-full'],
    );
    const image = visibleOf(avatar, 'avatar image')[0]!;
    expect(image.fills.find((p) => p.type === 'image')).toMatchObject({
      url: 'https://example.com/ana.png',
    });
    // The avatar takes precedence over the leadingIcon (InputChip, Chip.kt 2204 to 2216).
    expect(visibleOf(d.root, 'done')).toHaveLength(0);
    const icons = d.root.children.flatMap((c) =>
      'children' in c ? findAll(c, 'home') : [],
    );
    expect(icons.filter((n) => n.visible)).toHaveLength(0);
  });

  it('without an avatar, or outside the input, the chip stays as it was', () => {
    expect(
      visibleOf(draw('chip', { ...input, avatar: undefined }).root, 'avatar'),
    ).toHaveLength(0);
    expect(
      visibleOf(draw('chip', { ...input, composable: 'FilterChip' }).root, 'avatar'),
    ).toHaveLength(0);
  });

  it('the avatar pushes the label back and opens like the chip without a leading icon (inputChipPadding, Chip.kt 2946: start 4 with an avatar or without an icon)', () => {
    const withAvatar = draw('chip', input);
    const without = draw('chip', { ...input, avatar: undefined });
    const label = (d: ReturnType<typeof draw>) => visibleOf(d.root, 'label')[0]!;
    // the avatar (24) and the gap (8) push the label; the start without an icon is already 12 (4 + 8)
    expect(cx(label(withAvatar)) - cx(label(without))).toBeGreaterThan(24);
    const avatar = visibleOf(withAvatar.root, 'avatar')[0]!;
    expect(avatar.transform[4]).toBe(12);
  });

  it('the avatar of a disabled chip comes out at 0.38 (InputChipTokens.DisabledAvatarOpacity)', () => {
    const d = draw('chip', { ...input, enabled: 'false' });
    expect(visibleOf(d.root, 'avatar')[0]!.opacity).toBeCloseTo(0.38, 2);
  });
});

describe('MF5: image contentScale (decision 20)', () => {
  const fits: Record<string, string> = {
    Crop: 'cover',
    Fit: 'contain',
    FillBounds: 'fill',
    FillWidth: 'fill-width',
    FillHeight: 'fill-height',
    Inside: 'scale-down',
    None: 'none',
  };
  it.each(Object.entries(fits))('contentScale %s draws with fit %s', (scale, fit) => {
    const d = draw('image', { url: 'https://example.com/a.png', contentScale: scale });
    const images = d.root.children.filter(
      (n) => n.visible && n.fills.some((p) => p.type === 'image'),
    );
    expect(images).toHaveLength(1);
    expect(images[0]!.fills.find((p) => p.type === 'image')).toMatchObject({ fit });
  });
});

describe('MF5: divider with color and inset per end (decision 20)', () => {
  const line = (values: Values, mode: Mode = 'light') =>
    visibleOf(draw('divider', values, mode).root, 'line')[0]!;
  const ends = (values: Values) => {
    const l = line(values);
    return [l.transform[4], 360 - (l.transform[4] + l.width)];
  };

  it('the default color is outline-variant and the color field swaps the role, in light and dark', () => {
    for (const mode of ['light', 'dark'] as const) {
      expect(solid(line({}, mode).fills)).toBe(
        rgb(tokens(mode)['outline-variant'] as string),
      );
      expect(solid(line({ color: 'primary' }, mode).fills)).toBe(
        rgb(tokens(mode)['primary'] as string),
      );
      expect(solid(line({ color: 'surfaceContainerHighest' }, mode).fills)).toBe(
        rgb(tokens(mode)['surface-container-highest'] as string),
      );
    }
  });

  it('paddingStart and paddingEnd inset each end; the inset applies to both when both are empty', () => {
    expect(ends({})).toEqual([0, 0]);
    expect(ends({ paddingHorizontal: 16 })).toEqual([16, 16]);
    expect(ends({ paddingStart: 16 })).toEqual([16, 0]);
    expect(ends({ paddingEnd: 24 })).toEqual([0, 24]);
    expect(ends({ paddingStart: 8, paddingEnd: 24 })).toEqual([8, 24]);
    // with one of the two filled, the `paddingHorizontal` does not apply to the empty end
    expect(ends({ paddingHorizontal: 16, paddingStart: 4 })).toEqual([4, 0]);
    // a filled 0 is not empty: the per-end inset applies
    expect(ends({ paddingHorizontal: 16, paddingStart: 0, paddingEnd: 0 })).toEqual([
      0, 0,
    ]);
  });

  it('in vertical the insets apply at the top (start) and at the bottom (end)', () => {
    const l = line({ composable: 'VerticalDivider', paddingStart: 10, paddingEnd: 20 });
    expect(l.transform[5]).toBe(10);
    // the end cap has the height of paddingEnd
    const root = draw('divider', {
      composable: 'VerticalDivider',
      paddingStart: 10,
      paddingEnd: 20,
    }).root;
    // The default box is 16 high: the end cap is cut to what the start inset leaves, 16 - 10 = 6
    // (HC1 of #5611, the height cut). HC2: Compose's VerticalDivider (Divider.kt:77-89) has no inset parameters, so the
    // source does not settle the cap; 6 is the rule's cut, measured from the layout code.
    expect(findAll(root, 'end inset')[0]!.height).toBe(6);
  });
});

describe('MF5: progress-indicator with track and cap (decision 20)', () => {
  const lin = (values: Values, mode: Mode = 'light') =>
    draw(
      'progress-indicator',
      { composable: 'LinearProgressIndicator', progress: 0.3, ...values },
      mode,
    );

  it('the default track is secondary-container and the trackColor swaps the role', () => {
    for (const mode of ['light', 'dark'] as const) {
      const std = visibleOf(lin({}, mode).root, 'segment')[0]!;
      expect(solid(std.fills)).toBe(rgb(tokens(mode)['secondary-container'] as string));
      const alt = visibleOf(
        lin({ trackColor: 'errorContainer' }, mode).root,
        'segment',
      )[0]!;
      expect(solid(alt.fills)).toBe(rgb(tokens(mode)['error-container'] as string));
    }
  });

  it('the trackColor also paints the circular track, determinate and indeterminate', () => {
    const det = draw('progress-indicator', {
      composable: 'CircularProgressIndicator',
      progress: 0.6,
      trackColor: 'tertiaryContainer',
    });
    const arc = visibleOf(det.root, 'arc track')[0]!;
    expect(solid(arc.stroke!.paints)).toBe(
      rgb(tokens('light')['tertiary-container'] as string),
    );
    const ind = draw('progress-indicator', {
      composable: 'CircularProgressIndicator',
      trackColor: 'tertiaryContainer',
    });
    expect(visibleOf(ind.root, 'full track')).toHaveLength(1);
    // without trackColor, the indeterminate one has no track (circularIndeterminateTrackColor is transparent)
    expect(
      visibleOf(
        draw('progress-indicator', { composable: 'CircularProgressIndicator' }).root,
        'full track',
      ),
    ).toHaveLength(0);
  });

  it('strokeCap: Round (default) rounds, Butt and Square cut straight, in the linear and in the circular', () => {
    const radius = (n: SceneNode) => (n.type === 'rect' ? n.cornerRadius : -1);
    const full = tokens('light')['corner-full'];
    expect(radius(visibleOf(lin({}).root, 'bar')[0]!)).toBe(full);
    expect(radius(visibleOf(lin({ strokeCap: 'Round' }).root, 'bar')[0]!)).toBe(full);
    expect(radius(visibleOf(lin({ strokeCap: 'Butt' }).root, 'bar')[0]!)).toBe(0);
    expect(radius(visibleOf(lin({ strokeCap: 'Square' }).root, 'bar')[0]!)).toBe(0);
    const cap = (values: Values) =>
      visibleOf(
        draw('progress-indicator', {
          composable: 'CircularProgressIndicator',
          progress: 0.6,
          ...values,
        }).root,
        'indicator',
      )[0]!.stroke!.cap;
    expect(cap({})).toBe('round');
    expect(cap({ strokeCap: 'Butt' })).toBe('butt');
    expect(cap({ strokeCap: 'Square' })).toBe('square');
  });

  it('the gap between the indicator and the linear track is always 4 (Compose adds the thickness only outside Butt)', () => {
    const absX = (root: SceneNode, target: SceneNode, acc = 0): number | undefined => {
      const here = acc + root.transform[4];
      if (root === target) return here;
      if ('children' in root)
        for (const child of root.children) {
          const found = absX(child, target, here);
          if (found !== undefined) return found;
        }
      return undefined;
    };
    const gap = (strokeCap?: string) => {
      const d = lin({ strokeCap });
      const bar = visibleOf(d.root, 'bar')[0]!;
      const track = visibleOf(d.root, 'segment')[0]!;
      return absX(d.root, track)! - (absX(d.root, bar)! + bar.width);
    };
    for (const cap of [undefined, 'Round', 'Butt', 'Square']) expect(gap(cap)).toBe(4);
  });
});

describe('MF5: the code carries the parameter when the field is filled (decision 20)', () => {
  const params = (id: string) =>
    (typeOf(id).code as { compose?: { params?: Record<string, string> } }).compose
      ?.params ?? {};
  it('divider.color, progress.trackColor and strokeCap become parameters', () => {
    expect(params('divider')['color']).toBe('color');
    expect(params('progress-indicator')['trackColor']).toBe('trackColor');
    expect(params('progress-indicator')['strokeCap']).toBe('strokeCap');
  });
  it('strokeCap and color have a translation of the values to Compose', () => {
    const values = (id: string) =>
      (
        typeOf(id).code as {
          compose?: { values?: Record<string, Record<string, string>> };
        }
      ).compose?.values ?? {};
    expect(values('progress-indicator')['strokeCap']).toEqual({
      Round: 'StrokeCap.Round',
      Butt: 'StrokeCap.Butt',
      Square: 'StrokeCap.Square',
    });
    expect(values('divider')['color']?.['primary']).toBe(
      'MaterialTheme.colorScheme.primary',
    );
    expect(values('progress-indicator')['trackColor']?.['errorContainer']).toBe(
      'MaterialTheme.colorScheme.errorContainer',
    );
  });
  it('the avatar and the per-end inset appear in the code notes', () => {
    expect(JSON.stringify(typeOf('chip').code)).toMatch(/avatar = \{/);
    expect(JSON.stringify(typeOf('divider').code)).toMatch(/paddingStart/);
  });
});

describe('MF5: new examples (decision 22)', () => {
  const NEW: [string, string][] = [
    ['date-picker', "Today's day"],
    ['chip', 'With avatar'],
    ['divider', 'Inset per end'],
    ['progress-indicator', 'Colored track and butt cap'],
    ['text', 'Justified paragraph'],
    ['surface', 'Primary'],
  ];
  it.each(NEW)(
    '%s: the "%s" example exists and draws without warnings in light and dark',
    (id, name) => {
      const entry = entryOf(id);
      const example = entry.examples.find((e) => e.name === name);
      expect(example, `${id}: ${name}`).toBeDefined();
      for (const mode of ['light', 'dark'] as const)
        expect(drawIn(catalog, entry, example!.values as never, mode).warnings).toEqual(
          [],
        );
    },
  );
  it('the examples use the new fields', () => {
    const values = (id: string, name: string) =>
      entryOf(id).examples.find((e) => e.name === name)?.values ?? {};
    expect(values('date-picker', "Today's day")).toHaveProperty('today');
    expect(values('chip', 'With avatar')).toHaveProperty('avatar');
    expect(values('divider', 'Inset per end')).toHaveProperty('paddingStart');
    expect(values('divider', 'Inset per end')).toHaveProperty('paddingEnd');
    expect(values('progress-indicator', 'Colored track and butt cap')).toHaveProperty(
      'trackColor',
    );
    expect(values('progress-indicator', 'Colored track and butt cap')).toHaveProperty(
      'strokeCap',
    );
  });
});

describe('MF5: final test of the stage (the new fields do not touch what MF4 left)', () => {
  const t = (mode: Mode) => tokens(mode);
  const opaque = (c: string | undefined) => c !== undefined && /^#[0-9a-f]{6}$/i.test(c);

  it('the touched types draw, without the new fields, the same as before (no new field changes the default)', () => {
    // Without `today`, `avatar`, `color`, `paddingStart`, `paddingEnd`, `trackColor` and `strokeCap`, the default drawing
    // has the color, the inset, the track and the cap from before.
    const divider = draw('divider', { paddingHorizontal: 12 }).root;
    expect(visibleOf(divider, 'line')[0]!.transform[4]).toBe(12);
    expect(solid(visibleOf(divider, 'line')[0]!.fills)).toBe(
      rgb(t('light')['outline-variant'] as string),
    );
    const bar = draw('progress-indicator', {
      composable: 'LinearProgressIndicator',
      progress: 0.5,
    }).root;
    expect(solid(visibleOf(bar, 'segment')[0]!.fills)).toBe(
      rgb(t('light')['secondary-container'] as string),
    );
    expect(
      visibleOf(draw('chip', { composable: 'InputChip', label: 'a' }).root, 'avatar'),
    ).toEqual([]);
  });

  it.each(['light', 'dark'] as const)(
    'the inherited color, the two shadows, the gap and the opaque disabled state stay as MF4 left them (%s)',
    (mode) => {
      // inherited color: the text without `color` reads what the parent offered (on-primary over primary)
      const inherited = instantiateProvided(mode);
      expect(solid(inherited)).toBe(rgb(t(mode)['on-primary'] as string));
      // two shadows on the elevated card
      expect(
        draw('card', { composable: 'ElevatedCard' }, mode).root.effects,
      ).toHaveLength(2);
      // the outline gap of the outlined text-field with a value
      const outline = findAll(
        draw(
          'text-field',
          { composable: 'OutlinedTextField', label: 'E-mail', value: 'a@b.c' },
          mode,
        ).root,
        'outline',
      ).filter((n) => n.visible)[0]!;
      expect(outline.stroke?.gaps).toHaveLength(1);
      // the disabled switch does not stack transparency
      const sw = draw('switch', { checked: 'true', enabled: 'false' }, mode).root;
      const track = findAll(sw, 'track').filter((n) => n.visible)[0];
      expect(track === undefined || opaque(solid(track.fills))).toBe(true);
    },
  );

  it('at 10:37 the number under the handle stays on the handle, in on-primary', () => {
    const root = draw('time-picker', {
      composable: 'TimePicker',
      initialHour: 10,
      initialMinute: 37,
      is24Hour: 'true',
      selection: 'minute',
    }).root;
    const handle = findAll(root, 'handle')[0]!;
    const copies = findAll(handle, 'number under the handle');
    expect(copies).toHaveLength(12);
    for (const c of copies)
      expect(solid(c.fills)).toBe(rgb(t('light')['on-primary'] as string));
  });
});

/** The color of the `text` without `color` when the parent offered the `content-color` (`on-primary` over `primary`). */
function instantiateProvided(mode: Mode) {
  const entry = entryOf('text');
  const library = catalog.library!;
  const box = { x: 0, y: 0, ...entry.component!.size };
  const drawing = instantiate(
    entry.component!,
    { ...defaultValues(entry.type), text: 'Hello' } as never,
    box,
    {
      measure: approximateMeasurer,
      tokens: resolveTokens(library.tokens, {}, mode),
      ...(library.icons === undefined ? {} : { icons: library.icons }),
      provided: {
        'content-color': resolveTokens(library.tokens, {}, mode)['on-primary'],
      } as never,
    },
  );
  return texts(drawing.root, 'Hello')[0]?.fills;
}
