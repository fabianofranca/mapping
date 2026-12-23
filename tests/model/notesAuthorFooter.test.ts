// AU6 of #4196 (decisions 24 to 26): the notes library's author footer and the Author toggle.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTES_FILES, NOTES_ID, NOTES_SPEC_FILE } from '../../libraries/notes';
import { authorshipDrawingValues } from '../../src/model/components/authorship';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { parseComponentText } from '../../src/model/components/parseComponent';
import { walk, type SceneNode, type TextNode } from '../../src/model/components/scene';
import { parseSpecText } from '../../src/model/spec';
import { NOTE_LOOKS, notesCatalog } from './notesFixtures';

const ANA = { name: 'Ana Souza', email: 'ana@x.org' };
const BRUNO = { name: 'Bruno Lima', email: 'bruno@x.org' };
const CREATED = '2026-03-05T12:00:00.000Z';
const EDITED = '2026-04-10T12:00:00.000Z';

const component = notesCatalog().get(NOTES_ID)!.byType.get('note')!;
const old = (() => {
  const text = readFileSync(
    join(__dirname, 'fixtures', 'notes-v11-note.component.json'),
    'utf8',
  );
  const parsed = parseComponentText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.component;
})();

const EMPTY = {
  title: 'Rule',
  text: 'The body of the note.',
  rows: null,
  textAfter: null,
  links: null,
  // `card` is what the frozen version 11 component reads.
  card: null,
  type: null,
  theme: null,
  color: null,
  accent: null,
  icon: null,
  author: null,
};
const BOX = { x: 0, y: 0, width: 240, height: 120 };

interface Stamps {
  created?: { by?: { name: string; email: string }; at: string };
  edited?: { by?: { name: string; email: string }; at: string };
}

function draw(
  values: Record<string, unknown>,
  stamps: Stamps = {},
  file = component,
  box = BOX,
) {
  const { values: author, faces } = authorshipDrawingValues(stamps);
  const all = {
    ...EMPTY,
    ...values,
    ...author,
    ...(faces.length > 0 ? { $mentionFaces: faces } : {}),
  };
  return instantiate(file, all as never, box, { measure: approximateMeasurer });
}

const footer = (root: SceneNode): SceneNode | undefined =>
  [...walk(root)].find((n) => n.name === 'author-footer' && n.visible);
const textsOf = (node: SceneNode | undefined): TextNode[] =>
  node === undefined
    ? []
    : [...walk(node)].filter((n): n is TextNode => n.type === 'text');
const lineOf = (node: SceneNode | undefined): string =>
  textsOf(node)
    .flatMap((t) => (t.runs ?? []).map((r) => r.text))
    .join('');

/** The visible drawn leaves with their absolute positions: what a person sees, whatever the wrapping frames. */
function leaves(root: SceneNode): string[] {
  const out: string[] = [];
  const go = (n: SceneNode, ox: number, oy: number): void => {
    if (!n.visible) return;
    const x = ox + n.transform[4];
    const y = oy + n.transform[5];
    if ('children' in n && n.children.length > 0) n.children.forEach((c) => go(c, x, y));
    else out.push(`${n.type}:${n.name}@${x},${y}`);
  };
  go(root, 0, 0);
  return out;
}

describe('the note author footer', () => {
  const stamped: Stamps = { created: { by: ANA, at: CREATED } };

  it.each([
    ['sticky', NOTE_LOOKS.sticky],
    ['light', NOTE_LOOKS.light],
    ['dark', NOTE_LOOKS.dark],
  ])('draws the creator chip and the date in the %s look', (_name, look) => {
    const { root } = draw({ ...look }, stamped);
    const node = footer(root);
    expect(node).toBeDefined();
    const runs = textsOf(node).flatMap((t) => t.runs ?? []);
    expect(runs.filter((r) => r.avatar !== undefined).map((r) => r.text)).toEqual([
      'Ana Souza',
    ]);
    expect(lineOf(node)).toContain('2026-03-05');
  });

  it('adds "edited by" when someone else edited', () => {
    const { root } = draw({}, { ...stamped, edited: { by: BRUNO, at: EDITED } });
    expect(lineOf(footer(root))).toContain('edited by Bruno Lima');
  });

  it('adds "edited <date>" when the editor has no name', () => {
    const { root } = draw({}, { ...stamped, edited: { at: EDITED } });
    const line = lineOf(footer(root));
    expect(line).toContain('edited 2026-04-10');
    expect(line).not.toContain('edited by');
  });

  it("adds nothing for the creator's own edit", () => {
    const { root } = draw({}, { ...stamped, edited: { by: ANA, at: EDITED } });
    expect(lineOf(footer(root))).not.toContain('edited');
  });

  it('draws no footer with the Author toggle on hide', () => {
    const { root } = draw({ author: 'hide' }, stamped);
    expect(footer(root)).toBeUndefined();
  });

  it('draws it when the toggle is show', () => {
    expect(footer(draw({ author: 'show' }, stamped).root)).toBeDefined();
  });

  it('draws none in the compact look', () => {
    expect(footer(draw({ ...NOTE_LOOKS.compact }, stamped).root)).toBeUndefined();
  });

  it('draws a note without stamps exactly as version 11 did', () => {
    for (const card of [null, 'light', 'dark', 'compact'] as const) {
      const now = draw(card === null ? {} : { ...NOTE_LOOKS[card] });
      const before = draw({ card }, {}, old);
      expect(footer(now.root)).toBeUndefined();
      expect(leaves(now.root)).toEqual(leaves(before.root));
    }
  });

  it('keeps the note box at width x height', () => {
    const { root } = draw({ ...NOTE_LOOKS.light }, stamped);
    expect([root.width, root.height]).toEqual([BOX.width, BOX.height]);
    const f = footer(root)!;
    expect(f.transform[5] + f.height).toBeLessThanOrEqual(BOX.height);
  });

  it('keeps the footer inside the box when the text is long', () => {
    const text = 'A long line of text that needs several lines. '.repeat(12);
    const { root } = draw({ text }, stamped);
    const f = footer(root)!;
    expect(root.height).toBe(BOX.height);
    expect(f.transform[5] + f.height).toBeLessThanOrEqual(BOX.height + 0.001);
  });

  it('keeps the title and the text of a short note and leaves the footer out', () => {
    const short = { x: 0, y: 0, width: 240, height: 48 };
    const { root } = draw({}, stamped, component, short);
    expect(footer(root)).toBeUndefined();
    const names = [...walk(root)].filter((n) => n.visible).map((n) => n.name);
    expect(names).toContain('title');
    expect(names).toContain('text');
  });

  it('draws the footer at 96 high and keeps the title and the text', () => {
    const { root } = draw({}, stamped, component, { x: 0, y: 0, width: 240, height: 96 });
    expect(footer(root)).toBeDefined();
    const body = [...walk(root)].find((n) => n.name === 'body')!;
    expect(body.height).toBeGreaterThanOrEqual(44);
  });

  it('draws only the date, with no stray separator, when the stamp names nobody', () => {
    const { root } = draw({}, { created: { at: CREATED } });
    expect(lineOf(footer(root))).toBe('2026-03-05');
  });

  it("the Palette's preview shows no footer", () => {
    const preview = { title: 'Title', text: 'Write your comment here.' };
    expect(footer(draw(preview).root)).toBeUndefined();
  });
});

describe('the author field of the note type', () => {
  it('is an enum show/hide labeled Author in the look group', () => {
    const parsed = parseSpecText(NOTES_FILES.get(NOTES_SPEC_FILE) ?? '');
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const note = parsed.spec.layers[0]!.annotationTypes.find((t) => t.id === 'note')!;
    const field = note.fields.find((f) => f.key === 'author');
    expect(field).toMatchObject({
      label: 'Author',
      type: 'enum',
      options: ['show', 'hide'],
      group: 'look',
    });
    expect(field?.description).toBeTruthy();
  });
});
