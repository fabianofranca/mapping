// C2 of #4300 (#4537, decisions 1, 4 and 5): the mention chip in the `markdown` run item. A `markdown`
// item whose text is `{ "$field": <key> }` of a `mentions` field reads the stored text from the reserved
// `$mentionText.<key>` value, and each mention outside code becomes one chip run with the person's face.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../../src/model/components/instantiate';
import { markdownRuns } from '../../../src/model/components/markdownRuns';
import { walk, type TextNode } from '../../../src/model/components/scene';
import { PERSON_DRAWING_COLORS } from '../../../src/model/people';

type Raw = Record<string, unknown>;

const ANA = {
  email: 'ana@example.com',
  name: 'Ana',
  initials: 'A',
  color: 'purple',
  person: 'p-ana',
  photo: 'ana.webp',
};
const BRUNO = {
  email: 'bruno@example.com',
  name: 'Bruno Lima',
  initials: 'BL',
  color: 'teal',
  person: '',
  photo: '',
};

/** The values a note instance gets: the stored text, its `@Name` form, and the reserved mention values. */
function noteValues(stored: string, faces = [ANA, BRUNO]): FieldValues {
  return {
    text: stored.replace(/@\[([^\]]+)\]/g, (whole, email: string) => {
      const face = faces.find((f) => f.email === email);
      return `@${face?.name ?? email}`;
    }),
    '$mentionText.text': stored,
    $mentionFaces: faces,
  } as unknown as FieldValues;
}

function component(runs: unknown, extra: Raw = {}): ComponentFile {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 60 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'text',
          anchors: { left: 0, top: 0 },
          width: 100,
          height: 'hug',
          runs,
          font: { size: 14, lineHeight: 16.8 },
          color: '#102030',
          ...extra,
        },
      ],
    },
  } as unknown as ComponentFile;
}

const NOTE = [{ markdown: { $field: 'text' } }];

function textNode(
  runs: unknown,
  values: FieldValues,
  width = 400,
  extra: Raw = {},
): TextNode {
  const file = component(runs, extra);
  const options = { measure: approximateMeasurer };
  const { height } = measureComponent(file, values, { width, height: null }, options);
  const { root } = instantiate(file, values, { x: 0, y: 0, width, height }, options);
  return [...walk(root)].filter((n): n is TextNode => n.type === 'text')[0]!;
}

const chips = (node: TextNode) => (node.runs ?? []).filter((r) => r.avatar !== undefined);

describe('the mention chip: runs', () => {
  it('draws one chip per mention, with the name (no @), the face and the avatar', () => {
    const node = textNode(
      NOTE,
      noteValues('Ask @[ana@example.com] and @[bruno@example.com] now'),
    );
    const found = chips(node);
    expect(found.map((r) => r.text)).toEqual(['Ana', 'Bruno Lima']);
    expect(found[0]!.avatar).toEqual({
      initials: 'A',
      color: PERSON_DRAWING_COLORS.purple,
      diameter: expect.any(Number),
      person: 'p-ana',
      photo: 'ana.webp',
    });
    expect(found[1]!.avatar).toMatchObject({
      initials: 'BL',
      color: PERSON_DRAWING_COLORS.teal,
      person: '',
      photo: '',
    });
    expect((node.runs ?? []).map((r) => r.text).join('')).toBe(
      'Ask Ana and Bruno Lima now',
    );
  });

  it('a mention inside inline code or a code block stays the text as written', () => {
    const node = textNode(
      NOTE,
      noteValues(
        'Ask @[ana@example.com] about `@[x@y.z]`\n\n```\n@[ana@example.com]\n```',
      ),
    );
    expect(chips(node).map((r) => r.text)).toEqual(['Ana']);
    const text = (node.runs ?? []).map((r) => r.text).join('');
    expect(text).toContain('`@[x@y.z]`'.slice(1, -1));
    expect(text).toContain('@[ana@example.com]');
  });

  it('a mention with underscores is one chip and starts no emphasis', () => {
    const faces = [
      { ...ANA, email: 'a_b@x.y', name: 'AB' },
      { ...ANA, email: 'c_d@x.y', name: 'CD' },
    ];
    const node = textNode(NOTE, noteValues('@[a_b@x.y] and @[c_d@x.y] end', faces));
    expect(chips(node).map((r) => r.text)).toEqual(['AB', 'CD']);
    expect((node.runs ?? []).some((r) => r.italic)).toBe(false);
    expect((node.runs ?? []).map((r) => r.text).join('')).toBe('AB and CD end');
  });

  it('a mention inside bold keeps weight 700, outside it takes 600', () => {
    const node = textNode(
      NOTE,
      noteValues('plain @[ana@example.com] and **bold @[bruno@example.com]**'),
    );
    const [ana, bruno] = chips(node);
    expect(ana!.fontWeight).toBe(600);
    expect(bruno!.fontWeight).toBe(700);
  });

  it('an unknown email gives the email and its initials', () => {
    const node = textNode(NOTE, noteValues('hi @[zed.q@nowhere.io]', []));
    const [chip] = chips(node);
    expect(chip!.text).toBe('zed.q@nowhere.io');
    expect(chip!.avatar!.initials).toBe('Z');
    expect(chip!.avatar!.person).toBe('');
    expect(chip!.avatar!.photo).toBe('');
  });

  it('$concat around the field draws @Name text with no chip', () => {
    const node = textNode(
      [{ markdown: { $concat: [{ $field: 'text' }] } }],
      noteValues('Ask @[ana@example.com]'),
    );
    expect(chips(node)).toEqual([]);
    expect((node.runs ?? []).map((r) => r.text).join('')).toBe('Ask @Ana');
  });

  it('an $if whose taken branch is exactly the field draws the chips', () => {
    const run = {
      markdown: { $if: { $has: 'blank' }, then: 'x', else: { $field: 'text' } },
    };
    const node = textNode([run], noteValues('Ask @[ana@example.com]'));
    expect(chips(node).map((r) => r.text)).toEqual(['Ana']);
  });

  it('a field without $mentionText draws as before', () => {
    const values = { text: 'Ask @Ana about **it**' } as unknown as FieldValues;
    const node = textNode(NOTE, values);
    expect(chips(node)).toEqual([]);
    expect((node.runs ?? []).map((r) => r.text)).toEqual(['Ask @Ana about ', 'it']);
  });

  it('a note without mentions gives the same runs as before', () => {
    const plain = { text: 'one **two** three' } as unknown as FieldValues;
    const marked = {
      ...plain,
      '$mentionText.text': 'one **two** three',
    } as unknown as FieldValues;
    expect(textNode(NOTE, marked).runs).toEqual(textNode(NOTE, plain).runs);
  });

  it('a mention inside bold, italic or a link label is a chip too', () => {
    const node = textNode(
      NOTE,
      noteValues(
        'a **@[ana@example.com]** b _@[bruno@example.com]_ c [@[ana@example.com]](https://x.y)',
      ),
    );
    expect(chips(node).map((r) => r.text)).toEqual(['Ana', 'Bruno Lima', 'Ana']);
    expect(chips(node)[0]!.fontWeight).toBe(700);
  });

  it('a mention right after an opening parenthesis is no mention, as in the app (no chip, no missing face)', () => {
    // `$mentionFaces` lists the mentions the app's grammar finds (`extractMessageMentions`), and `(` does not open one.
    const node = textNode(
      NOTE,
      noteValues('Owner (@[ana@example.com]) and @[bruno@example.com]', [BRUNO]),
    );
    expect(chips(node).map((r) => r.text)).toEqual(['Bruno Lima']);
    expect((node.runs ?? []).map((r) => r.text).join('')).toContain(
      '(@[ana@example.com])',
    );
  });

  it('private-use characters in the text neither shift nor fake a mention', () => {
    const node = textNode(
      NOTE,
      noteValues('\uE000 hi @[ana@example.com] \uE0000\uE001 end'),
    );
    expect(chips(node).map((r) => r.text)).toEqual(['Ana']);
    expect((node.runs ?? []).map((r) => r.text).join('')).toBe('hi Ana 0 end');
  });

  it('a repeat row column named like the note field draws its own text', () => {
    const rows = [{ text: 'row @Zed' }];
    const file = component(NOTE);
    const frame = file.template as unknown as { children: Raw[] };
    frame.children = [
      {
        type: 'repeat',
        field: 'rows',
        template: { type: 'frame', children: [frame.children[0]] },
      },
    ];
    const values = {
      ...noteValues('top @[ana@example.com]'),
      rows,
    } as unknown as FieldValues;
    const options = { measure: approximateMeasurer };
    const { root } = instantiate(
      file,
      values,
      { x: 0, y: 0, width: 300, height: 60 },
      options,
    );
    const texts = [...walk(root)].filter((n): n is TextNode => n.type === 'text');
    expect(texts.flatMap((n) => n.runs ?? []).filter((r) => r.avatar)).toEqual([]);
    expect(texts.map((n) => n.text).join('|')).toBe('row @Zed');
  });

  it('markdownRuns without faces never makes a chip', () => {
    const runs = markdownRuns('@[ana@example.com]', {}, 'mono');
    expect(runs.map((r) => r.text).join('')).toBe('@[ana@example.com]');
  });
});

describe('the mention chip: look (decision 5)', () => {
  const values = noteValues('Hi @[ana@example.com] there');
  const node = textNode(NOTE, values, 400);
  const [chip] = chips(node);
  const lineHeight = 16.8;
  const height = lineHeight + 2;

  it('is a pill: height line + 2, radius half of it, background at 0.12 of the run color', () => {
    expect(chip!.background).toBe('#1020301f');
    expect(chip!.radius).toBeCloseTo(height / 2, 6);
    expect(chip!.padding?.[0]).toBe(1);
  });

  it('the avatar is height - 4 wide, 2 px from the left edge, the name 4 px after it', () => {
    const diameter = height - 4;
    expect(chip!.avatar!.diameter).toBeCloseTo(diameter, 6);
    // the drawing puts the name at padding[1]: 2 + diameter + 4
    expect(chip!.padding?.[1]).toBeCloseTo(2 + diameter + 4, 6);
    expect(chip!.fontWeight).toBe(600);
    expect(chip!.color).toBe('#102030');
  });

  it('the piece is the leading box + the name + 8 px of right padding', () => {
    const layout = node.runLayout!;
    const piece = layout.lines[0]!.pieces.find((p) => p.chip)!;
    const name = approximateMeasurer('Ana', {
      family: chip!.fontFamily,
      size: chip!.fontSize,
      weight: 600,
      italic: false,
      lineHeight,
      letterSpacing: 0,
    }).width;
    expect(piece.height).toBeCloseTo(height, 6);
    expect(piece.width).toBeCloseTo(2 + (height - 4) + 4 + name + 8, 6);
  });

  it('the measurement does not depend on the photo', () => {
    const noPhoto = noteValues('Hi @[ana@example.com] there', [
      { ...ANA, person: '', photo: '' },
      BRUNO,
    ]);
    const a = textNode(NOTE, values, 400);
    const b = textNode(NOTE, noPhoto, 400);
    expect(a.runLayout).toEqual(b.runLayout);
  });
});
