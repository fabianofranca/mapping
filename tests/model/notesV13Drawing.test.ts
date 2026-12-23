// D2 of stage #5100 (decision 36, boards 2 to 5): the note's drawing at notes library version 13. The placeholders on the
// editor canvas only, a dark sticky's ink, the custom columns and the sections, the tags as chips and as dots on the
// compact card, and the box that stays `width` × `height`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTES_FILES, NOTES_ID } from '../../libraries/notes';
import { applyTokens } from '../../src/model/components/tokens';
import { loadSpecComponents, parseSpecText } from '../../src/model';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { walk, type SceneNode, type TextNode } from '../../src/model/components/scene';
import { authorshipDrawingValues } from '../../src/model/components/authorship';
import {
  compositeOver,
  contrastRatio,
  rgbOf,
  rgbaOf,
} from '../../src/model/design/audit/colorMath';
import { notesCatalog } from './notesFixtures';

const component = notesCatalog().get(NOTES_ID)!.byType.get('note')!;

type Cell = { id: string; name: string; type: 'string' | 'number' | 'boolean' };
const KEY_VALUE: Cell[] = [
  { id: 'key', name: 'Key', type: 'string' },
  { id: 'value', name: 'Value', type: 'string' },
];
const columnRows = (columns: Cell[]) =>
  columns.map((c, index) => ({
    $column_name: c.name,
    $column_id: c.id,
    $column_type: c.type,
    $column_index: index,
  }));
const tagRows = (tags: { name: string; color: string }[]) =>
  tags.map((t, index) => ({
    $tag_name: t.name,
    $tag_color: t.color,
    $tag_icon: '',
    $tag_index: index,
  }));

// As the app hands the values: every field present, empty ones null, plus the resolved columns and the tags.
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
  '$columns:rows': columnRows(KEY_VALUE),
  '$tags:tags': [],
};
const PLACEHOLDERS = {
  '$placeholder:title': 'Title',
  '$placeholder:text': 'Write here.',
};
const BOX = { x: 0, y: 0, width: 300, height: 360 };

function draw(
  values: Record<string, unknown>,
  box = BOX,
  extra: Record<string, unknown> = {},
) {
  return instantiate(component, { ...EMPTY, ...values, ...extra } as never, box, {
    measure: approximateMeasurer,
    style: { name: 'Event' },
  });
}

const nodes = (root: SceneNode, name: string) =>
  [...walk(root)].filter((n) => n.name === name && n.visible);
/** The absolute top-left of every visible node with that name. */
function placed(root: SceneNode, name: string): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const go = (n: SceneNode, ox: number, oy: number): void => {
    if (!n.visible) return;
    const x = ox + n.transform[4];
    const y = oy + n.transform[5];
    if (n.name === name) out.push({ x, y });
    if ('children' in n) for (const c of n.children) go(c, x, y);
  };
  go(root, 0, 0);
  return out;
}
const textOf = (root: SceneNode, name: string) =>
  nodes(root, name).map((n) =>
    n.type === 'text'
      ? ((n as TextNode).runs?.map((r) => r.text).join('') ?? (n as TextNode).text)
      : '',
  );

describe('the placeholders (board 2)', () => {
  it('a new empty note draws the title and text hints at 45% on the editor canvas', () => {
    const drawn = draw({}, BOX, PLACEHOLDERS);
    expect(textOf(drawn.root, 'title')).toEqual(['Title']);
    expect(textOf(drawn.root, 'text')).toEqual(['Write here.']);
    expect(nodes(drawn.root, 'title')[0]!.opacity).toBeCloseTo(0.45);
    expect(nodes(drawn.root, 'text')[0]!.opacity).toBeCloseTo(0.45);
    expect(drawn.warnings).toEqual([]);
  });

  it('draws no hint in render_marking or an image export (no placeholder values)', () => {
    const drawn = draw({});
    expect(textOf(drawn.root, 'title').join('')).toBe('');
    expect(textOf(drawn.root, 'text').join('')).toBe('');
  });

  it.each([
    ['a title', { title: 'T' }],
    ['a text', { text: 'x' }],
    ['rows', { rows: [{ key: 'a', value: '1' }] }],
    ['details', { details: 'x' }],
    ['links', { links: [{ label: '', address: 'https://a.test' }] }],
    ['a tag', { '$tags:tags': tagRows([{ name: 'a', color: '#FF0000' }]) }],
  ])('a note with %s draws no hint', (_name, values) => {
    const drawn = draw(values, BOX, PLACEHOLDERS);
    expect(textOf(drawn.root, 'title')).not.toContain('Title');
    expect(textOf(drawn.root, 'text')).not.toContain('Write here.');
  });

  it('the Palette preview is unchanged: the hints draw as the title and the text', () => {
    const drawn = instantiate(
      component,
      { ...EMPTY, ...component.preview } as never,
      { x: 0, y: 0, width: 240, height: 120 },
      { measure: approximateMeasurer },
    );
    expect(textOf(drawn.root, 'title')).toEqual(['Title']);
    expect(textOf(drawn.root, 'text')).toEqual(['Write your comment here.']);
    expect(nodes(drawn.root, 'title')[0]!.opacity).toBe(1);
  });
});

describe("a dark sticky's ink (board 3)", () => {
  const authorStamps = {
    created: { by: { name: 'Ana', email: 'ana@x.test' }, at: '2026-03-05T10:00:00Z' },
  };

  it.each(['#20262E', '#6B1D3A', '#1D3557'])(
    'color %s: the text, keys, chip, links and footer pass 4.5:1',
    (color) => {
      const { values: author } = authorshipDrawingValues(authorStamps);
      const drawn = draw(
        {
          noteType: 'sticky',
          color,
          title: 'Title',
          text: 'The body, with a [link](https://a.test).',
          rows: [{ key: 'a', value: 'plain words' }],
          details: 'After the rows.',
          links: [{ label: 'Spec', address: 'https://example.com' }],
          ...author,
        },
        { x: 0, y: 0, width: 300, height: 420 },
      );
      const under = (() => {
        const rgba = rgbaOf(color)!;
        return compositeOver(rgba, { r: 255, g: 255, b: 255 });
      })();
      const seen = new Set<string>();
      for (const node of walk(drawn.root)) {
        if (node.type !== 'text' || !node.visible) continue;
        if (node.name === 'value') continue; // a value is colored by its kind, checked with the contrast of the looks
        const ink = node.fills[0]?.type === 'solid' ? rgbOf(node.fills[0].color) : null;
        if (ink && node.name !== undefined) {
          seen.add(node.name);
          expect(contrastRatio(ink, under), node.name).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const name of [
        'title',
        'key',
        'chip-name',
        'link-label',
        'text-after',
        'author-line',
      ])
        expect(seen, name).toContain(name);
    },
  );

  it('a color that is not a swatch no longer falls back to yellow', () => {
    const drawn = draw({ noteType: 'sticky', color: '#20262E' });
    const fill = drawn.root.fills[0];
    expect(fill).toMatchObject({ type: 'solid', color: '#20262E' });
  });
});

describe('the columns and the sections (board 4)', () => {
  const COLUMNS: Cell[] = [
    { id: 'name', name: 'Name', type: 'string' },
    { id: 'qty', name: 'Qty', type: 'number' },
    { id: 'done', name: 'Done', type: 'boolean' },
  ];
  const ROWS = [
    { $section: 'Request' },
    { name: 'apples', qty: 3, done: 'true' },
    { name: 'pears', qty: 5, done: 'false' },
  ];

  it('the first column is the name, a boolean is ●/○, the header shows and the section is a title', () => {
    const drawn = draw({ noteType: 'card', theme: 'light', rows: ROWS }, BOX, {
      '$columns:rows': columnRows(COLUMNS),
    });
    expect(textOf(drawn.root, 'head-key')).toEqual(['Name', 'Qty', 'Done']);
    expect(textOf(drawn.root, 'section')).toEqual(['REQUEST']);
    expect(textOf(drawn.root, 'key')).toEqual(['apples', 'pears']);
    expect(textOf(drawn.root, 'value')).toEqual(['3', '●', '5', '○']);
    expect(textOf(drawn.root, 'count')).toEqual(['2 rows']);
    expect(drawn.warnings).toEqual([]);
  });

  it('the sticky draws the same cells, with the header', () => {
    const drawn = draw({ noteType: 'sticky', rows: ROWS }, BOX, {
      '$columns:rows': columnRows(COLUMNS),
    });
    expect(textOf(drawn.root, 'head-key')).toEqual(['Name', 'Qty', 'Done']);
    expect(textOf(drawn.root, 'key')).toEqual(['apples', 'pears']);
    expect(textOf(drawn.root, 'value')).toEqual(['3', '●', '5', '○']);
    expect(drawn.warnings).toEqual([]);
  });

  it('the Key and Value columns draw no header, as before', () => {
    const drawn = draw({
      noteType: 'card',
      theme: 'light',
      rows: [{ key: 'a', value: '1' }],
    });
    expect(textOf(drawn.root, 'head-key')).toEqual([]);
    expect(textOf(drawn.root, 'key')).toEqual(['a']);
  });

  it('a migrated section row (a `_section` title) draws as a title, not a "## " key', () => {
    const drawn = draw({ noteType: 'sticky', rows: [{ $section: 'Response' }] });
    expect(textOf(drawn.root, 'section')).toEqual(['RESPONSE']);
    expect(textOf(drawn.root, 'key')).toEqual([]);
  });
});

describe('the tags (board 5)', () => {
  const TAGS = tagRows([
    { name: 'billing', color: '#1D4ED8' },
    { name: 'urgent', color: '#FFD9E8' },
  ]);

  it('draw as chips under the title, filled with the tag color and with readable ink', () => {
    const drawn = draw({ noteType: 'card', theme: 'light', title: 'T' }, BOX, {
      '$tags:tags': TAGS,
    });
    const chips = nodes(drawn.root, 'tag');
    expect(chips).toHaveLength(2);
    expect(textOf(drawn.root, 'tag-name')).toEqual(['billing', 'urgent']);
    expect(chips.map((c) => c.fills[0])).toMatchObject([
      { color: '#1D4ED8' },
      { color: '#FFD9E8' },
    ]);
    const [title] = nodes(drawn.root, 'title');
    expect(placed(drawn.root, 'tag')[0]!.y).toBeGreaterThanOrEqual(
      placed(drawn.root, 'title')[0]!.y + title!.height,
    );
    chips.forEach((chip, i) => {
      const bg = rgbOf(String((chip.fills[0] as { color: string }).color))!;
      const text = nodes(chip, 'tag-name')[0]!;
      const ink = rgbOf((text.fills[0] as { color: string }).color)!;
      expect(contrastRatio(ink, bg), `tag ${i}`).toBeGreaterThanOrEqual(4.5);
    });
    expect(nodes(drawn.root, 'tag-dot')).toEqual([]);
  });

  it('wrap onto more lines when they do not fit', () => {
    const many = tagRows(
      Array.from({ length: 8 }, (_, i) => ({
        name: `tag number ${i}`,
        color: '#1D4ED8',
      })),
    );
    const drawn = draw({ noteType: 'card', theme: 'light', title: 'T' }, BOX, {
      '$tags:tags': many,
    });
    const rows = new Set(placed(drawn.root, 'tag').map((c) => c.y));
    expect(rows.size).toBeGreaterThan(1);
  });

  it('the compact card draws 8px dots at the end of its line and no footer', () => {
    const drawn = draw(
      {
        noteType: 'compact card',
        theme: 'light',
        title: 'T',
        rows: [{ key: 'a', value: '1' }],
      },
      BOX,
      {
        '$tags:tags': TAGS,
      },
    );
    const dots = nodes(drawn.root, 'tag-dot');
    expect(dots).toHaveLength(2);
    expect(dots.every((d) => d.width === 8 && d.height === 8)).toBe(true);
    expect(nodes(drawn.root, 'tag')).toEqual([]);
    expect(nodes(drawn.root, 'count')).toEqual([]);
    expect(nodes(drawn.root, 'author-footer')).toEqual([]);
    expect(placed(drawn.root, 'tag-dot')[0]!.x).toBeGreaterThan(
      placed(drawn.root, 'title')[0]!.x,
    );
  });
});

describe('the box (decision 36)', () => {
  it.each([
    ['sticky', 'system'],
    ['card', 'light'],
    ['card', 'dark'],
  ])('%s %s stays width × height with everything on', (noteType, theme) => {
    const box = { x: 0, y: 0, width: 280, height: 260 };
    const drawn = draw(
      {
        noteType,
        theme,
        title: 'checkout_started',
        text: 'Sent when the checkout opens.',
        rows: [
          { $section: 'Request' },
          { key: 'source', value: '{cart}' },
          { key: 'total', value: '149.90' },
        ],
        details: 'A remark.',
        links: [{ label: 'Spec', address: 'https://example.com' }],
      },
      box,
      { '$tags:tags': tagRows([{ name: 'a', color: '#1D4ED8' }]) },
    );
    expect(drawn.root.width).toBe(280);
    expect(drawn.root.height).toBe(260);
    expect(drawn.warnings).toEqual([]);
  });
});

// Decision 5 (stage #5789): the note converted to notes 14 draws exactly what the old look drew at version 13.
const frozenSpec = (() => {
  const parsed = parseSpecText(
    readFileSync(join(__dirname, 'fixtures', 'notes-v13.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
})();
const oldComponent = loadSpecComponents(
  frozenSpec,
  `specs/${NOTES_ID}/notes.spec.json`,
  frozenSpec.version,
  (path) =>
    path.endsWith('components/note.json')
      ? readFileSync(join(__dirname, 'fixtures', 'notes-v13-note.component.json'), 'utf8')
      : NOTES_FILES.get(path.slice(`specs/${NOTES_ID}/`.length)),
).byType.get('note')!;

function scene(
  drawing: typeof component,
  values: Record<string, unknown>,
  mode: 'light' | 'dark',
) {
  const tokens = drawing.tokenTables!.get({ mode });
  return instantiate(
    applyTokens(drawing, tokens),
    { ...EMPTY, ...FILLED, ...values } as never,
    { x: 0, y: 0, width: 300, height: 360 },
    { measure: approximateMeasurer, tokens, style: { name: 'Event' } },
  ).root;
}

const FILLED = {
  title: 'checkout_started',
  text: 'Body with `code` and a [link](https://a.test).',
  rows: [{ $section: 'Request' }, { key: 'a', value: '"x"' }, { key: 'b', value: '{v}' }],
  details: 'A remark.',
  links: [{ label: 'Spec', address: 'https://example.com' }],
  '$tags:tags': tagRows([{ name: 'a', color: '#1D4ED8' }]),
};

/**
 * The compact card without what A2 of #5789 changed on purpose: the ellipsis of the chip's name and the hugging height
 * (and so the vertical position) of the tag dots.
 */
function withoutCompactLineFix(node: SceneNode): unknown {
  const copy: Record<string, unknown> = { ...node };
  if (node.name === 'chip-name' && node.type === 'text') {
    copy.style = { ...node.style, ellipsis: undefined };
  }
  if (node.name === 'tag-dots') {
    delete copy.transform;
    delete copy.height;
  }
  if ('children' in node) copy.children = node.children.map(withoutCompactLineFix);
  return copy;
}

describe('the old looks draw the same after the conversion', () => {
  it.each([
    ['sticky', 'sticky', 'system', ['light']],
    ['light', 'card', 'light', ['light', 'dark']],
    ['dark', 'card', 'dark', ['light', 'dark']],
    ['compact', 'compact card', 'light', ['light', 'dark']],
  ] as const)('%s is the same scene as %s / %s', (card, noteType, theme, modes) => {
    for (const mode of modes) {
      const now = scene(component, { noteType, theme }, mode);
      // A section title is drawn in upper case now (decision 36 of #5100, board 4): give the old drawing its title so.
      const rows = [{ $section: 'REQUEST' }, ...FILLED.rows.slice(1)];
      const before = scene(oldComponent, { card, rows }, mode);
      if (noteType === 'compact card') {
        expect(withoutCompactLineFix(now)).toEqual(withoutCompactLineFix(before));
      } else {
        expect(now).toEqual(before);
      }
    }
  });
});
