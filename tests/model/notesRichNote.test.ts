// The rich note (stage #4150, RN5): notes library version 9. The package is valid, the update from version 8 is
// additive, a version 8 note keeps its boxes, the kind chip shows only with a style, each card look draws and fits at
// its default size, the Links rows carry their link boxes and every ink passes 4.5:1 on its fill (decision 19).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTES_FILES, NOTES_ID, NOTES_SPEC_FILE } from '../../libraries/notes';
import { diffSpecs, missingMigrations, parseSpecText, type Spec } from '../../src/model';
import { validateLibrary } from '../../src/model/library';
import { parseComponentText } from '../../src/model/components/parseComponent';
import {
  resolveSizing,
  resolveSizingFields,
} from '../../src/model/components/sizingResolve';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { parseIconsFile } from '../../src/model/components/icons';
import type { SceneNode, TextNode } from '../../src/model/components/scene';
import {
  compositeOver,
  contrastRatio,
  rgbOf,
  rgbaOf,
} from '../../src/model/design/audit/colorMath';
import { NOTE_LOOKS, notesCatalog } from './notesFixtures';

const FIXTURES = join(__dirname, 'fixtures');

function loadSpec(text: string): Spec {
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

const current = loadSpec(NOTES_FILES.get(NOTES_SPEC_FILE) ?? '');
const v8 = loadSpec(readFileSync(join(FIXTURES, 'notes-v8.spec.json'), 'utf8'));
const noteType = current.layers[0]!.annotationTypes.find((t) => t.id === 'note')!;

const catalog = notesCatalog();
const component = catalog.get(NOTES_ID)!.byType.get('note')!;

// As the app hands the values: every field present, empty ones null.
const EMPTY = {
  title: null,
  tags: null,
  text: null,
  rows: null,
  details: null,
  links: null,
  noteType: null,
  theme: null,
  color: null,
  accent: null,
  icon: null,
  author: null,
  // What the app adds for a drawing: the resolved columns (Key and Value) and the tags of the `tags` field.
  '$columns:rows': [
    { $column_name: 'Key', $column_id: 'key', $column_type: 'string', $column_index: 0 },
    {
      $column_name: 'Value',
      $column_id: 'value',
      $column_type: 'string',
      $column_index: 1,
    },
  ],
  '$tags:tags': [],
};
const row = (key: string, value: string) => ({ key, value });
const link = (label: string, address: string) => ({ label, address });

function draw(
  values: Record<string, unknown>,
  box = { x: 0, y: 0, width: 240, height: 120 },
  style?: { name: string },
) {
  const rows = values.rows as { key?: string; value?: string }[] | undefined;
  // A "## " row of the old table is a section row now (`{ $section }`), as the app hands it.
  const asRows = rows?.map((r) =>
    r.key?.startsWith('## ') ? { $section: r.key.slice(3) } : r,
  );
  return instantiate(
    component,
    { ...EMPTY, ...values, ...(asRows ? { rows: asRows } : {}) } as never,
    box,
    {
      measure: approximateMeasurer,
      ...(style ? { style } : {}),
    },
  );
}

interface Visit {
  readonly node: SceneNode;
  readonly x: number;
  readonly y: number;
  /** The opaque color painted under the node. */
  readonly under: { r: number; g: number; b: number };
}

/** Every drawn node with its absolute position and what is painted under it. */
function visit(root: SceneNode): Visit[] {
  const out: Visit[] = [];
  const walk = (node: SceneNode, ox: number, oy: number, under: Visit['under']): void => {
    if (!node.visible) return;
    const x = ox + node.transform[4];
    const y = oy + node.transform[5];
    out.push({ node, x, y, under });
    let next = under;
    for (const paint of node.fills) {
      if (paint.type !== 'solid') continue;
      const rgba = rgbaOf(paint.color);
      if (rgba) next = compositeOver({ ...rgba, a: rgba.a * (paint.opacity ?? 1) }, next);
    }
    if ('children' in node) for (const child of node.children) walk(child, x, y, next);
  };
  walk(root, 0, 0, { r: 255, g: 255, b: 255 });
  return out;
}

const named = (root: SceneNode, name: string) =>
  visit(root).filter((v) => v.node.name === name);

describe('notes library version 14', () => {
  it('the package is valid at the new version, with the icon set and twelve files', () => {
    const files = [...NOTES_FILES].map(([path, text]) => ({ path, text }));
    const report = validateLibrary({ files, specPath: NOTES_SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(current.version).toBe(14);
    expect(current.formatVersion).toBe(41);
    expect(current.icons).toBe('icons.json');
    expect(NOTES_FILES.size).toBe(12);
  });

  it('the note offers Type, Theme, Color, Accent, Icon and Links, with a "Look" group and a dashed arrow', () => {
    expect(noteType.fields.map((f) => f.key)).toEqual([
      'title',
      'tags',
      'text',
      'rows',
      'details',
      'links',
      'noteType',
      'theme',
      'color',
      'accent',
      'icon',
      'author',
      'width',
      'height',
    ]);
    const field = (key: string) => noteType.fields.find((f) => f.key === key)!;
    expect(field('noteType')).toMatchObject({
      type: 'enum',
      label: 'Type',
      options: ['sticky', 'card', 'compact card'],
    });
    expect(field('theme')).toMatchObject({
      type: 'enum',
      label: 'Theme',
      options: ['light', 'dark', 'system'],
    });
    expect(field('accent')).toMatchObject({ type: 'color', label: 'Accent' });
    expect(field('icon')).toMatchObject({ type: 'icon', label: 'Icon' });
    const links = field('links');
    expect(links.type === 'table' && links.columns).toMatchObject([
      { key: 'label', type: 'string' },
      { key: 'address', type: 'string', required: true },
    ]);
    expect(noteType.fieldGroups?.map((g) => g.name)).toEqual(['Look']);
    for (const key of ['noteType', 'theme', 'color', 'accent', 'icon']) {
      expect(field(key).group, key).toBe('look');
    }
    expect(noteType.arrows).toEqual({ line: 'dashed', end: 'dot' });
  });

  it('the icon set draws the three glyphs of the note and the generic ones for the Icon field', () => {
    const parsed = parseIconsFile(JSON.parse(NOTES_FILES.get('icons.json') ?? '{}'));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(Object.keys(parsed.set.icons).sort()).toEqual(
      [
        'alert',
        'bolt',
        'bookmark',
        'chart',
        'check',
        'code',
        'flag',
        'info',
        'lightbulb',
        'link',
        'mapping',
        'question',
        'star',
      ].sort(),
    );
  });

  it('the update from version 8 breaks Text after and the color names, and the migration of version 10 covers both', () => {
    const changes = diffSpecs(v8, current);
    expect(changes.filter((c) => c.kind === 'breaking').length).toBeGreaterThan(0);
    expect(missingMigrations(v8, current)).toEqual([]);
  });

  it('a version 8 note draws in the same boxes (title, text, rows, text after, a color)', () => {
    const parsed = parseComponentText(
      readFileSync(join(FIXTURES, 'notes-v8-note.component.json'), 'utf8'),
    );
    if (!parsed.ok) throw new Error('v8 component');
    const values = {
      title: 'Limit',
      text: 'Only sign up with an approved limit.',
      rows: [row('source', 'cart'), row('total', '149.90')],
      details: 'Source: pricing.',
      color: '#D6E8FF',
    };
    // The version 8 component reads the old field and color names.
    const oldValues = { ...values, textAfter: values.details, color: 'blue' };
    const box = { x: 0, y: 0, width: 240, height: 200 };
    const before = instantiate(
      parsed.component,
      { ...EMPTY, card: null, ...oldValues } as never,
      box,
      {
        measure: approximateMeasurer,
      },
    );
    const after = draw(values, box);
    // The sticky rows gained dotted leaders (decision 26), so the value boxes move; the rest stays.
    for (const name of ['title', 'text', 'key', 'text-after']) {
      const a = named(before.root, name).map(({ x, y, node }) => [
        x,
        y,
        node.width,
        node.height,
      ]);
      const b = named(after.root, name).map(({ x, y, node }) => [
        x,
        y,
        node.width,
        node.height,
      ]);
      expect(b.length, name).toBeGreaterThan(0);
      expect(b, name).toEqual(a);
    }
    expect(after.warnings).toEqual([]);
  });
});

describe('the kind chip', () => {
  it('shows only with a style: its name, and a dot without an icon', () => {
    const without = draw({ title: 'Event' });
    expect(named(without.root, 'chip')).toEqual([]);
    const withStyle = draw({ title: 'Event' }, undefined, { name: 'Event' });
    const [chip] = named(withStyle.root, 'chip');
    expect(chip).toBeDefined();
    const [name] = named(withStyle.root, 'chip-name');
    expect((name!.node as TextNode).text).toBe('Event');
    expect(named(withStyle.root, 'chip-dot')).toHaveLength(1);
    expect(withStyle.warnings).toEqual([]);
  });

  it('with an icon it draws the icon in place of the dot', () => {
    const drawn = draw({ title: 'Event', icon: 'bolt', accent: '#7C3AED' }, undefined, {
      name: 'Event',
    });
    expect(named(drawn.root, 'chip-dot')).toEqual([]);
    expect(drawn.warnings).toEqual([]);
  });
});

describe('the four looks', () => {
  const parts = {
    title: 'checkout_started',
    text: 'Sent when the **checkout** opens, see `cart`.',
    rows: [row('source', 'cart'), row('total', '149.90')],
    links: [link('Event spec', 'https://example.com/spec')],
  };

  it.each(['sticky', 'light', 'dark'] as const)(
    '%s draws and fits at the default size 240 × 120 with a title and a text',
    (card) => {
      const drawn = draw({
        title: 'Title',
        text: 'Write your comment here.',
        ...NOTE_LOOKS[card],
      });
      expect(drawn.warnings).toEqual([]);
    },
  );

  it.each(['sticky', 'light', 'dark'] as const)(
    '%s fits every part at 280 × 260 with the chip, rows and links',
    (card) => {
      const drawn = draw(
        { ...parts, ...NOTE_LOOKS[card] },
        { x: 0, y: 0, width: 280, height: 260 },
        { name: 'Event' },
      );
      expect(drawn.warnings).toEqual([]);
    },
  );

  it('compact draws only the chip and the title, on one line, at about 40 high', () => {
    const drawn = draw(
      { ...parts, ...NOTE_LOOKS.compact },
      { x: 0, y: 0, width: 240, height: 40 },
      { name: 'Event' },
    );
    expect(drawn.warnings).toEqual([]);
    for (const hidden of ['text', 'key', 'link-label']) {
      expect(named(drawn.root, hidden), hidden).toEqual([]);
    }
    const [title] = named(drawn.root, 'title');
    const [chip] = named(drawn.root, 'chip');
    expect(title!.y).toBe(chip!.y + (chip!.node.height - title!.node.height) / 2);
    expect(title!.x).toBeGreaterThan(chip!.x + chip!.node.width);
  });

  it('compact is always 40 high, whatever the Height field says; the others follow it', () => {
    const height = (values: Record<string, unknown>) =>
      resolveSizing(component, { ...EMPTY, ...values } as never).height.spec;
    expect(height({ ...NOTE_LOOKS.compact, height: 200 })).toBe(40);
    expect(height({ ...NOTE_LOOKS.compact })).toBe(40);
    expect(height({ ...NOTE_LOOKS.light, height: 200 })).toBe(200);
    expect(height({})).toBe(120);
    // Only the other looks resize by the Height field (the compact card has no vertical handles).
    const fields = (look: 'light' | 'compact') =>
      resolveSizingFields(component, {
        ...EMPTY,
        ...NOTE_LOOKS[look],
        height: 200,
      } as never);
    expect(fields('compact').height).toBeUndefined();
    expect(fields('light').height).toBe('height');
  });

  it('light and dark draw the accent stripe; sticky does not', () => {
    for (const card of ['light', 'dark', 'compact'] as const) {
      expect(
        named(
          draw({ title: 'T', ...NOTE_LOOKS[card], accent: '#7C3AED' }).root,
          'stripe',
        ),
        card,
      ).toHaveLength(1);
    }
    expect(named(draw({ title: 'T' }).root, 'stripe')).toEqual([]);
  });
});

describe('the Links rows', () => {
  it('carry their link boxes, one per row, in order', () => {
    const drawn = draw(
      {
        links: [link('Spec', 'https://example.com/spec'), link('', 'mapping://p/m/ab12')],
      },
      { x: 0, y: 0, width: 240, height: 120 },
    );
    expect(drawn.links?.map((l) => l.href)).toEqual([
      'https://example.com/spec',
      'mapping://p/m/ab12',
    ]);
    expect(drawn.links?.[0]?.box.width).toBeGreaterThan(100);
  });

  it('show the label, or the address when the label is empty, and an address that is no link has no box and no warning', () => {
    const drawn = draw({
      links: [link('', 'https://example.com/a'), link('Plain', 'example.com')],
    });
    const labels = named(drawn.root, 'link-label').map((v) => (v.node as TextNode).text);
    expect(labels).toEqual(['https://example.com/a', 'Plain']);
    expect(drawn.links?.map((l) => l.href)).toEqual(['https://example.com/a']);
    expect(drawn.warnings).toEqual([]);
  });

  it('use the mapping icon for a mapping:// address and the link icon for the rest', () => {
    const drawn = draw({
      links: [link('A', 'mapping://p/m/ab12'), link('B', 'https://example.com')],
    });
    const icons = named(drawn.root, 'link-row').map((v) => {
      const group = (v.node as { children: readonly SceneNode[] }).children[0]!;
      return group.name;
    });
    expect(icons).toHaveLength(2);
    expect(icons[0]).not.toBe(icons[1]);
  });
});

/** The icon name, the icon's color and the label's color of each link row. */
function linkRows(drawn: ReturnType<typeof draw>) {
  return named(drawn.root, 'link-row').map((v) => {
    const [icon, label] = (v.node as { children: readonly SceneNode[] }).children;
    const stroke = (
      icon as { children: readonly { stroke?: { paints: { color?: string }[] } }[] }
    ).children[0]?.stroke?.paints[0];
    const fill = label?.fills[0];
    return {
      icon: icon?.name,
      iconColor: stroke?.color,
      labelColor: fill?.type === 'solid' ? fill.color : undefined,
    };
  });
}

describe('a link row draws as a link exactly when it opens (decision 12 of #4134)', () => {
  const plain = linkRows(
    draw({ ...NOTE_LOOKS.light, links: [link('x', 'plain text')] }),
  )[0]!;
  const linked = linkRows(
    draw({ ...NOTE_LOOKS.light, links: [link('x', 'https://example.com')] }),
  )[0]!;

  it('the link and the key colors differ, so the cases below tell them apart', () => {
    expect(plain.iconColor).toBeDefined();
    expect(linked.iconColor).toBeDefined();
    expect(linked.iconColor).not.toBe(plain.iconColor);
    expect(linked.labelColor).not.toBe(plain.labelColor);
  });

  it('a trailing space: the link icon and color, one link box with the trimmed address, no message', () => {
    const drawn = draw({
      ...NOTE_LOOKS.light,
      links: [link('', 'https://example.com ')],
    });
    const [rowOfDrawn] = linkRows(drawn);
    expect(rowOfDrawn).toEqual(linked);
    expect(drawn.links?.map((l) => l.href)).toEqual(['https://example.com']);
    expect(drawn.warnings).toEqual([]);
  });

  it.each(['https://', 'https://exa mple.com'])(
    '%s: the link icon and the key color, no link box and no message',
    (address) => {
      const drawn = draw({ ...NOTE_LOOKS.light, links: [link('', address)] });
      expect(linkRows(drawn)[0]).toEqual({ ...plain, icon: 'link' });
      expect(drawn.links ?? []).toEqual([]);
      expect(drawn.warnings).toEqual([]);
    },
  );

  it('a leading space on a mapping:// address: the mapping icon, the link color and one link box', () => {
    const drawn = draw({
      ...NOTE_LOOKS.light,
      links: [link('', ' mapping://p/m/aaaaaaaa')],
    });
    const [r] = linkRows(drawn);
    expect(r?.icon).toBe('mapping');
    expect(r?.iconColor).toBe(linked.iconColor);
    expect(r?.labelColor).toBe(linked.labelColor);
    expect(drawn.links?.map((l) => l.href)).toEqual(['mapping://p/m/aaaaaaaa']);
    expect(drawn.warnings).toEqual([]);
  });

  it('the rows of today draw as before', () => {
    const drawn = draw({
      ...NOTE_LOOKS.light,
      links: [
        link('', 'https://example.com'),
        link('', 'mapping://p/m/aaaaaaaa'),
        link('', 'http://a.test'),
      ],
    });
    expect(linkRows(drawn).map((r) => r.icon)).toEqual(['link', 'mapping', 'link']);
    expect(linkRows(drawn).every((r) => r.iconColor === linked.iconColor)).toBe(true);
    expect(linkRows(drawn).every((r) => r.labelColor === linked.labelColor)).toBe(true);
    expect(drawn.links).toHaveLength(3);
  });
});

describe("the note's table (RN6)", () => {
  const trow = (key: string, value: string, type = '', required = '') => ({
    key,
    value,
    type,
    required,
  });
  /** The acceptance note: a section and four data rows, one value of each kind. */
  const REQUEST = [
    trow('## Request', ''),
    trow('userId', '{userId}'),
    trow('retries', '3', 'number'),
    trow('name', '"Ana"'),
    trow('active', 'true'),
  ];
  const BOX = { x: 0, y: 0, width: 300, height: 360 };
  const textOf = (root: SceneNode, name: string) =>
    named(root, name).map((v) => (v.node as TextNode).text);
  const inkOf = (v: Visit) => {
    const fill = v.node.fills[0];
    return fill?.type === 'solid' ? fill.color.toLowerCase() : undefined;
  };

  it('rows are a custom-columns table with sections; Type and Required are annotation columns now (version 14)', () => {
    const rows = noteType.fields.find((f) => f.key === 'rows')!;
    expect(rows).toMatchObject({ customColumns: true, sections: true });
    expect(rows.type === 'table' && rows.columns).toMatchObject([
      { key: 'key' },
      { key: 'value' },
    ]);
    expect(current.version).toBe(14);
  });

  it('a row whose key starts with "## " is a section: the key without the prefix, in bold, over the full width', () => {
    const drawn = draw({ ...NOTE_LOOKS.light, rows: REQUEST }, BOX);
    expect(textOf(drawn.root, 'section')).toEqual(['Request']);
    const [section] = named(drawn.root, 'section');
    expect((section!.node as TextNode).style.fontWeight).toBeGreaterThanOrEqual(700);
    // The section is not a data row: four keys and four values, none of them "## Request".
    expect(textOf(drawn.root, 'key')).toEqual(['userId', 'retries', 'name', 'active']);
    expect(textOf(drawn.root, 'value')).toHaveLength(4);
    expect(drawn.warnings).toEqual([]);
  });

  it('the footer counts the data rows, not the sections', () => {
    expect(
      textOf(draw({ ...NOTE_LOOKS.light, rows: REQUEST }, BOX).root, 'count'),
    ).toEqual(['4 rows']);
    expect(
      textOf(draw({ ...NOTE_LOOKS.dark, rows: [row('a', '1')] }, BOX).root, 'count'),
    ).toEqual(['1 row']);
    expect(
      textOf(
        draw(
          {
            ...NOTE_LOOKS.light,
            rows: [row('## A', ''), row('x', '1'), row('## B', '')],
          },
          BOX,
        ).root,
        'count',
      ),
    ).toEqual(['1 row']);
  });

  it.each(['sticky', 'light', 'dark'] as const)(
    '%s colors each value by its kind and leaves prose alone',
    (card) => {
      const drawn = draw(
        {
          ...NOTE_LOOKS[card],
          rows: [
            row('v', '{userId}'),
            row('n', '3'),
            row('q', '"Ana"'),
            row('b', 'true'),
            row('p', 'a few words'),
          ],
        },
        BOX,
      );
      const inks = named(drawn.root, 'value').map(inkOf);
      expect(new Set(inks).size).toBe(5);
      // The prose value has the ink of the card's own text (the same as the title would have).
      const ink = inkOf(
        named(draw({ ...NOTE_LOOKS[card], title: 'T' }, BOX).root, 'title')[0]!,
      );
      expect(inks[4]).toBe(ink);
    },
  );

  it('light and dark alternate the row fills; sticky does not fill rows', () => {
    const rows = [row('a', '1'), row('b', '2'), row('c', '3')];
    for (const card of ['light', 'dark'] as const) {
      const fills = named(draw({ ...NOTE_LOOKS[card], rows }, BOX).root, 'row').map(
        (v) =>
          v.node.fills.some(
            (paint) => paint.type === 'solid' && paint.color !== 'transparent',
          )
            ? 'filled'
            : 'plain',
      );
      expect(fills, card).toEqual(['plain', 'filled', 'plain']);
    }
    for (const v of named(draw({ ...NOTE_LOOKS.sticky, rows }, BOX).root, 'row')) {
      expect(v.node.fills).toEqual([]);
    }
  });

  it('the text after rows is a footnote with the info icon on a card, plain text on the sticky', () => {
    const values = { rows: [row('a', '1')], details: 'Source: pricing.' };
    for (const card of ['light', 'dark'] as const) {
      const drawn = draw({ ...NOTE_LOOKS[card], ...values }, BOX);
      expect(named(drawn.root, 'info'), card).toHaveLength(1);
      expect(textOf(drawn.root, 'text-after')).toEqual(['Source: pricing.']);
    }
    const sticky = draw({ ...NOTE_LOOKS.sticky, ...values }, BOX);
    expect(named(sticky.root, 'info')).toEqual([]);
    expect(textOf(sticky.root, 'text-after')).toEqual(['Source: pricing.']);
    // A card with no rows keeps the text after as plain text too.
    expect(
      named(draw({ ...NOTE_LOOKS.light, details: 'Source.' }, BOX).root, 'info'),
    ).toEqual([]);
  });

  it('the sticky draws dotted leaders between key and value, with no header and no count', () => {
    const drawn = draw({ ...NOTE_LOOKS.sticky, rows: REQUEST }, BOX);
    expect(named(drawn.root, 'leader')).toHaveLength(4);
    for (const gone of ['head-key', 'head-value', 'count']) {
      expect(named(drawn.root, gone), gone).toEqual([]);
    }
    expect(textOf(drawn.root, 'section')).toEqual(['Request']);
    expect(drawn.warnings).toEqual([]);
  });

  it('the cards have no leaders, and the compact card has no table at all', () => {
    expect(
      named(draw({ ...NOTE_LOOKS.light, rows: REQUEST }, BOX).root, 'leader'),
    ).toEqual([]);
    const compact = draw(
      { ...NOTE_LOOKS.compact, rows: REQUEST, title: 'T' },
      { x: 0, y: 0, width: 240, height: 40 },
    );
    for (const gone of ['key', 'value', 'section', 'head-key', 'count', 'leader']) {
      expect(named(compact.root, gone), gone).toEqual([]);
    }
  });

  it('the cards draw the title in the mono family when there are rows', () => {
    const mono = (values: Record<string, unknown>) =>
      (
        named(draw({ title: 'checkout', ...values }, BOX).root, 'title')[0]!
          .node as TextNode
      ).style.fontFamily;
    expect(mono({ ...NOTE_LOOKS.light, rows: [row('a', '1')] })).toMatch(/mono/i);
    expect(mono({ ...NOTE_LOOKS.light })).not.toMatch(/mono/i);
    expect(mono({ ...NOTE_LOOKS.sticky, rows: [row('a', '1')] })).not.toMatch(/mono/i);
    expect(mono({ ...NOTE_LOOKS.compact, rows: [row('a', '1')] })).not.toMatch(/mono/i);
  });

  it('a Type or Required left on a section row does not turn the column on', () => {
    const drawn = draw(
      {
        ...NOTE_LOOKS.light,
        rows: [trow('## Request', '', 'x', 'yes'), trow('userId', '{userId}')],
      },
      BOX,
    );
    expect(named(drawn.root, 'head-type')).toEqual([]);
    expect(named(drawn.root, 'head-required')).toEqual([]);
  });

  it('a section row is never filled, and the sticky wraps a long value inside its row', () => {
    const light = draw({ ...NOTE_LOOKS.light, rows: REQUEST }, BOX);
    const [section] = named(light.root, 'row').filter(
      (v) => named(v.node, 'section').length > 0,
    );
    expect(section?.node.fills).toEqual([{ type: 'solid', color: 'transparent' }]);

    const long = 'a value that runs on and on about nothing in particular, twice over';
    const sticky = draw({ ...NOTE_LOOKS.sticky, rows: [row('k', long)] });
    expect(sticky.warnings).toEqual([]);
    const [value] = named(sticky.root, 'value');
    expect(value!.node.width).toBeLessThan(216);
  });
});

describe('contrast (decision 19)', () => {
  // The six swatches and two dark fills: the sticky's ink follows the fill (`$inkOn`), so a dark color reads too.
  const COLORS = [
    '#FFF1A8',
    '#D6E8FF',
    '#D7F5DC',
    '#FFD9E8',
    '#FFE0C2',
    '#E9EAEC',
    '#20262E',
    '#6B1D3A',
  ];
  const cases: [string, Record<string, unknown>, number][] = [
    ...COLORS.map((color): [string, Record<string, unknown>, number] => [
      `sticky ${color}`,
      { ...NOTE_LOOKS.sticky, color },
      20,
    ]),
    ['light', { ...NOTE_LOOKS.light }, 24],
    ['dark', { ...NOTE_LOOKS.dark }, 24],
    // The compact card draws only the chip's name and the title.
    ['compact', { ...NOTE_LOOKS.compact }, 2],
  ];

  it.each(cases)('%s: every ink passes 4.5:1 on its fill', (_name, look, least) => {
    const drawn = draw(
      {
        title: 'checkout_started',
        text: 'Sent when the **checkout** opens, see `cart` and [the policy](https://example.com).\n\n- first\n- second',
        details: 'A `remark` under the rows.',
        rows: [
          { key: '## Request', value: '', type: '', required: '' },
          { key: 'source', value: '{cart}', type: 'string', required: 'yes' },
          { key: 'total', value: '149.90', type: 'number', required: 'no' },
          { key: 'name', value: '"Ana"', type: '', required: '' },
          { key: 'active', value: 'true', type: '', required: '' },
          { key: 'note', value: 'plain words', type: '', required: '' },
        ],
        links: [
          link('Event spec', 'https://example.com/spec'),
          link('Not a link', 'example.com'),
        ],
        ...look,
      },
      { x: 0, y: 0, width: 300, height: 480 },
      { name: 'Event' },
    );
    let checked = 0;
    for (const { node, under } of visit(drawn.root)) {
      if (node.type !== 'text') continue;
      const nodeInk =
        node.fills[0]?.type === 'solid' ? rgbOf(node.fills[0].color) : undefined;
      for (const run of node.runs ?? [{ color: undefined, background: undefined }]) {
        const ink = run.color === undefined ? nodeInk : rgbOf(run.color);
        if (!ink || ('icon' in run && run.icon)) continue;
        const backdrop = run.background
          ? (() => {
              const bg = rgbaOf(run.background);
              return bg ? compositeOver(bg, under) : under;
            })()
          : under;
        expect(
          contrastRatio(ink, backdrop),
          `${node.name} ${JSON.stringify(run.color ?? node.fills[0])}`,
        ).toBeGreaterThanOrEqual(4.5);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(least);
  });
});
