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
import { notesCatalog } from './notesFixtures';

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
  text: null,
  rows: null,
  textAfter: null,
  links: null,
  card: null,
  color: null,
  accent: null,
  icon: null,
};
const row = (key: string, value: string) => ({ key, value });
const link = (label: string, address: string) => ({ label, address });

function draw(
  values: Record<string, unknown>,
  box = { x: 0, y: 0, width: 240, height: 120 },
  style?: { name: string },
) {
  return instantiate(component, { ...EMPTY, ...values } as never, box, {
    measure: approximateMeasurer,
    ...(style ? { style } : {}),
  });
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

describe('notes library version 9', () => {
  it('the package is valid at the new version, with the icon set and twelve files', () => {
    const files = [...NOTES_FILES].map(([path, text]) => ({ path, text }));
    const report = validateLibrary({ files, specPath: NOTES_SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(current.version).toBe(9);
    expect(current.formatVersion).toBe(36);
    expect(current.icons).toBe('icons.json');
    expect(NOTES_FILES.size).toBe(12);
  });

  it('the note offers Card, Color, Accent, Icon and Links, with a "Look" group and a dashed arrow', () => {
    expect(noteType.fields.map((f) => f.key)).toEqual([
      'title',
      'text',
      'rows',
      'textAfter',
      'links',
      'card',
      'color',
      'accent',
      'icon',
      'width',
      'height',
    ]);
    const field = (key: string) => noteType.fields.find((f) => f.key === key)!;
    expect(field('card')).toMatchObject({
      type: 'enum',
      label: 'Card',
      options: ['sticky', 'light', 'dark', 'compact'],
    });
    expect(field('accent')).toMatchObject({ type: 'color', label: 'Accent' });
    expect(field('icon')).toMatchObject({ type: 'icon', label: 'Icon' });
    const links = field('links');
    expect(links.type === 'table' && links.columns).toMatchObject([
      { key: 'label', type: 'string' },
      { key: 'address', type: 'string', required: true },
    ]);
    expect(noteType.fieldGroups?.map((g) => g.name)).toEqual(['Look']);
    for (const key of ['card', 'color', 'accent', 'icon']) {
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

  it('the update from version 8 is additive: no break, no migration needed', () => {
    const changes = diffSpecs(v8, current);
    expect(changes.filter((c) => c.kind === 'breaking')).toEqual([]);
    expect(changes.length).toBeGreaterThan(0);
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
      textAfter: 'Source: pricing.',
      color: 'blue',
    };
    const box = { x: 0, y: 0, width: 240, height: 200 };
    const before = instantiate(parsed.component, { ...EMPTY, ...values } as never, box, {
      measure: approximateMeasurer,
    });
    const after = draw(values, box);
    for (const name of ['title', 'text', 'key', 'value', 'text-after']) {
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
      const drawn = draw({ title: 'Title', text: 'Write your comment here.', card });
      expect(drawn.warnings).toEqual([]);
    },
  );

  it.each(['sticky', 'light', 'dark'] as const)(
    '%s fits every part at 280 × 260 with the chip, rows and links',
    (card) => {
      const drawn = draw(
        { ...parts, card },
        { x: 0, y: 0, width: 280, height: 260 },
        { name: 'Event' },
      );
      expect(drawn.warnings).toEqual([]);
    },
  );

  it('compact draws only the chip and the title, on one line, at about 40 high', () => {
    const drawn = draw(
      { ...parts, card: 'compact' },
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
    expect(height({ card: 'compact', height: 200 })).toBe(40);
    expect(height({ card: 'compact' })).toBe(40);
    expect(height({ card: 'light', height: 200 })).toBe(200);
    expect(height({})).toBe(120);
    // Only the other looks resize by the Height field (the compact card has no vertical handles).
    const fields = (card: string) =>
      resolveSizingFields(component, { ...EMPTY, card, height: 200 } as never);
    expect(fields('compact').height).toBeUndefined();
    expect(fields('light').height).toBe('height');
  });

  it('light and dark draw the accent stripe; sticky does not', () => {
    for (const card of ['light', 'dark', 'compact']) {
      expect(
        named(draw({ title: 'T', card, accent: '#7C3AED' }).root, 'stripe'),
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

  it('show the label, or the address when the label is empty, and an address that is no link warns and has no box', () => {
    const drawn = draw({
      links: [link('', 'https://example.com/a'), link('Plain', 'example.com')],
    });
    const labels = named(drawn.root, 'link-label').map((v) => (v.node as TextNode).text);
    expect(labels).toEqual(['https://example.com/a', 'Plain']);
    expect(drawn.links?.map((l) => l.href)).toEqual(['https://example.com/a']);
    expect(drawn.warnings.join('\n')).toMatch(
      /invalid value in action\.open: example\.com/,
    );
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

describe('contrast (decision 19)', () => {
  const COLORS = ['yellow', 'blue', 'green', 'pink', 'orange', 'gray'];
  const cases: [string, Record<string, unknown>, number][] = [
    ...COLORS.map((color): [string, Record<string, unknown>, number] => [
      `sticky ${color}`,
      { card: 'sticky', color },
      8,
    ]),
    ['light', { card: 'light' }, 8],
    ['dark', { card: 'dark' }, 8],
    // The compact card draws only the chip's name and the title.
    ['compact', { card: 'compact' }, 2],
  ];

  it.each(cases)('%s: every ink passes 4.5:1 on its fill', (_name, look, least) => {
    const drawn = draw(
      {
        title: 'checkout_started',
        text: 'Sent when the **checkout** opens, see `cart` and [the policy](https://example.com).\n\n- first\n- second',
        textAfter: 'A `remark` under the rows.',
        rows: [row('source', 'cart'), row('total', '149.90')],
        links: [
          link('Event spec', 'https://example.com/spec'),
          link('Not a link', 'example.com'),
        ],
        ...look,
      },
      { x: 0, y: 0, width: 280, height: 320 },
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
