// RN4 (#4200, decisions 11 and 13 of #4150): the `action: { open }` node key. Validation, the link boxes of
// an instance (one per `repeat` row, none for a hidden node) and the warning for an address that is no link.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
} from '../../../src/model/components/instantiate';
import { linkBoxesOf, linkOf } from '../../../src/model/components/nodeAction';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';
import { walk, type SceneNode } from '../../../src/model/components/scene';
import { checkSchema } from '../../support/jsonSchema';

const schema: Record<string, unknown> = JSON.parse(
  readFileSync(new URL('../../../docs/component.schema.json', import.meta.url), 'utf8'),
);

type Raw = Record<string, unknown>;

const box = (action: unknown, extra: Raw = {}): Raw => ({
  type: 'frame',
  width: 20,
  height: 10,
  ...(action === undefined ? {} : { action }),
  ...extra,
});

function component(children: Raw[], version = 4, root: Raw = {}): Raw {
  return {
    format: 'mapping-component',
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 200, height: 100 },
    template: {
      type: 'frame',
      layout: { type: 'row', gap: 0 },
      children,
      ...root,
    },
  };
}

const errors = (children: Raw[], version = 4): string[] =>
  validateComponent(component(children, version));

function draw(raw: Raw, values: FieldValues = {}) {
  return instantiate(
    raw as unknown as ComponentFile,
    values,
    { x: 0, y: 0, width: 200, height: 100 },
    { measure: approximateMeasurer },
  );
}

const open = (value: unknown) => ({ open: value });

describe('action: validation', () => {
  it('accepts a literal link, an expression and an empty literal', () => {
    expect(errors([box(open('https://example.com'))])).toEqual([]);
    expect(errors([box(open('http://example.com/a?b=1'))])).toEqual([]);
    expect(errors([box(open('mapping://project/m/abc'))])).toEqual([]);
    expect(errors([box(open({ $field: 'url' }))])).toEqual([]);
    expect(
      errors([box(open({ $concat: ['https://x.org/', { $field: 'id' }] }))]),
    ).toEqual([]);
    expect(errors([box(open(''))])).toEqual([]);
    expect(parseComponent(component([box(open('https://example.com'))])).ok).toBe(true);
  });

  it('is a common key: it is valid on every node type and on the root', () => {
    const nodes: Raw[] = [
      { type: 'rect', width: 5, height: 5, action: open('https://a.org') },
      { type: 'ellipse', width: 5, height: 5, action: open('https://a.org') },
      { type: 'text', text: 'x', action: open('https://a.org') },
      { type: 'slot', action: open('https://a.org') },
    ];
    for (const node of nodes) expect(errors([node]), String(node.type)).toEqual([]);
    expect(
      validateComponent(component([], 4, { action: open('https://a.org') })),
    ).toEqual([]);
  });

  it('a literal that is not a link is an error at the path', () => {
    for (const bad of [
      'example.com',
      'javascript:alert(1)',
      '#anchor',
      'ftp://x.org',
      ' ',
    ]) {
      const found = errors([box(open(bad))]);
      expect(found.length, bad).toBe(1);
      expect(found[0], bad).toMatch(/^template\.children\[0\]\.action\.open: /);
    }
  });

  it('only `open` is a key, and it is required, with a text or an expression', () => {
    expect(errors([box({ open: 'https://a.org', close: 'x' })])).toEqual([
      'template.children[0].action.close: unknown key: close',
    ]);
    expect(errors([box({})])).toEqual([
      'template.children[0].action.open: required field',
    ]);
    expect(errors([box('https://a.org')])).toEqual([
      'template.children[0].action: expected an object with `open`',
    ]);
    expect(errors([box(open(3))])).not.toEqual([]);
    expect(errors([box(open(true))])).not.toEqual([]);
  });

  it('is `only allowed with formatVersion 4` below it', () => {
    expect(errors([box(open('https://a.org'))], 3)).toEqual([
      'template.children[0].action: only allowed with formatVersion 4',
    ]);
  });

  it('the JSON schema agrees with parseComponent on what it accepts and refuses', () => {
    for (const ok of [open('https://a.org'), open({ $field: 'url' }), open('')]) {
      const c = component([box(ok)]);
      expect(checkSchema(schema, c), JSON.stringify(ok)).toEqual([]);
      expect(parseComponent(c).ok, JSON.stringify(ok)).toBe(true);
    }
    for (const bad of [{ open: 'a', close: 'b' }, {}, 'https://a.org', { open: 3 }]) {
      const c = component([box(bad)]);
      expect(checkSchema(schema, c).length, JSON.stringify(bad)).toBeGreaterThan(0);
      expect(parseComponent(c).ok, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('linkOf trims the address (decision 11 of #4134)', () => {
  it('returns the trimmed href', () => {
    expect(linkOf(' https://example.com ')).toEqual({ href: 'https://example.com' });
    expect(linkOf('\tmapping://p/m/abc\n')).toEqual({ href: 'mapping://p/m/abc' });
  });

  it('treats a blank text as no link and no warning', () => {
    expect(linkOf('   ')).toEqual({});
  });

  it('keeps an invalid address as it is', () => {
    expect(linkOf('https://')).toEqual({ invalid: 'https://' });
  });
});

describe('a padded address in a drawing', () => {
  it('draws the link box with the trimmed href and no warning', () => {
    const result = draw(component([box(open({ $field: 'url' }))]), {
      url: ' https://example.com ',
    });
    expect(result.links?.map((l) => l.href)).toEqual(['https://example.com']);
    expect(result.warnings.filter((w) => w.includes('action.open'))).toEqual([]);
  });
});

describe('linkOf', () => {
  it('is live for an absolute http(s) address or a mapping:// reference', () => {
    expect(linkOf('https://example.com')).toEqual({ href: 'https://example.com' });
    expect(linkOf('http://example.com')).toEqual({ href: 'http://example.com' });
    expect(linkOf('mapping://p/m/abc')).toEqual({ href: 'mapping://p/m/abc' });
  });

  it('an empty value is no link and no warning; any other text is no link, with a warning', () => {
    expect(linkOf('')).toEqual({});
    expect(linkOf(undefined)).toEqual({});
    expect(linkOf(null)).toEqual({});
    expect(linkOf('#anchor')).toEqual({ invalid: '#anchor' });
    expect(linkOf('example.com')).toEqual({ invalid: 'example.com' });
    expect(linkOf('javascript:alert(1)')).toEqual({ invalid: 'javascript:alert(1)' });
    expect(linkOf(42)).toEqual({ invalid: '42' });
  });
});

describe('action: the link boxes of an instance', () => {
  it('lists the box and the href of a link node, in the root space', () => {
    const { links } = draw(
      component([
        box(undefined),
        box(open('https://example.com'), { width: 30, height: 12 }),
      ]),
    );
    expect(links).toEqual([
      { box: { x: 20, y: 0, width: 30, height: 12 }, href: 'https://example.com' },
    ]);
  });

  it('a mapping:// reference is a link too', () => {
    const { links } = draw(component([box(open('mapping://proj/m/ab12'))]));
    expect(links).toEqual([
      { box: { x: 0, y: 0, width: 20, height: 10 }, href: 'mapping://proj/m/ab12' },
    ]);
  });

  it('composes the position of the ancestors (padding and nesting)', () => {
    const raw = component([
      {
        type: 'frame',
        layout: { type: 'column', padding: 7 },
        width: 100,
        height: 60,
        children: [box(undefined), box(open('https://a.org'))],
      },
    ]);
    expect(draw(raw).links).toEqual([
      { box: { x: 7, y: 17, width: 20, height: 10 }, href: 'https://a.org' },
    ]);
  });

  it('reads the field of the instance', () => {
    const raw = component([box(open({ $field: 'url' }))]);
    expect(draw(raw, { url: 'https://field.example' }).links?.map((l) => l.href)).toEqual(
      ['https://field.example'],
    );
    expect(draw(raw, {}).links ?? []).toEqual([]);
  });

  it('an empty value is no link and no warning', () => {
    const result = draw(component([box(open({ $field: 'url' }))]), { url: '' });
    expect(result.links ?? []).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('another text is no link, with the warning `invalid value in action.open`', () => {
    for (const bad of ['example.com', 'javascript:alert(1)', '#anchor']) {
      const result = draw(component([box(open({ $field: 'url' }))]), { url: bad });
      expect(result.links ?? [], bad).toEqual([]);
      expect(result.warnings, bad).toEqual([`invalid value in action.open: ${bad}`]);
    }
  });

  it('a hidden node has no box, and neither has what is under a hidden one', () => {
    const raw = component([
      box(open('https://a.org'), { visible: false }),
      {
        type: 'frame',
        visible: { $field: 'show' },
        width: 40,
        height: 10,
        children: [box(open('https://b.org'))],
      },
      box(open('https://c.org')),
    ]);
    expect(draw(raw, { show: 'no' }).links?.map((l) => l.href)).toEqual([
      'https://c.org',
    ]);
    expect(draw(raw, { show: 'yes' }).links?.map((l) => l.href)).toEqual([
      'https://b.org',
      'https://c.org',
    ]);
  });

  it('a repeat gives one box per row, each with its own address', () => {
    const raw = component([
      {
        type: 'repeat',
        field: 'links',
        template: box(open({ $field: 'address' }), { height: 10 }),
      },
    ]);
    const { links } = draw(raw, {
      links: [
        { address: 'https://one.org' },
        { address: 'mapping://p/m/two' },
        { address: '' },
        { address: 'https://four.org' },
      ],
    });
    expect(links?.map((l) => [l.box.y, l.href])).toEqual([
      [0, 'https://one.org'],
      [10, 'mapping://p/m/two'],
      [30, 'https://four.org'],
    ]);
  });

  it('the scene is the same with and without the key (the MCP draws as before)', () => {
    const withKey = draw(component([box(open('https://a.org')), box(undefined)]));
    const without = draw(component([box(undefined), box(undefined)]));
    const strip = (root: SceneNode): unknown =>
      JSON.parse(
        JSON.stringify(root, (key, value: unknown) =>
          key === 'href' ? undefined : value,
        ),
      );
    expect(strip(withKey.root)).toEqual(strip(without.root));
    expect(withKey.warnings).toEqual(without.warnings);
  });

  it('follows what is drawn: a path scaled to its box, a node with `scale`, a mirrored one', () => {
    const icon = (extra: Raw = {}): Raw => ({
      type: 'path',
      d: 'M0 0H24V24H0Z',
      viewBox: [24, 24],
      width: 48,
      height: 48,
      action: open('https://icon.example'),
      ...extra,
    });
    expect(draw(component([icon()])).links).toEqual([
      { box: { x: 0, y: 0, width: 48, height: 48 }, href: 'https://icon.example' },
    ]);
    // `scale` 2 around the center of the 20×10 box at (10, 10): it is drawn 40×20, from (0, 5).
    const padded = (child: Raw): Raw => ({
      type: 'frame',
      width: 100,
      height: 50,
      layout: { type: 'row', padding: 10 },
      children: [child],
    });
    const scaled = draw(
      component([padded(box(open('https://s.example'), { scale: 2 }))]),
    ).links;
    expect(scaled).toEqual([
      { box: { x: 0, y: 5, width: 40, height: 20 }, href: 'https://s.example' },
    ]);
    // A mirrored icon (rtl) is still where it is drawn: inside its own box.
    const mirrored = draw(
      component([icon({ mirror: true })], 4, { direction: 'rtl' }),
    ).links;
    expect(mirrored?.[0]?.box).toEqual({ x: 152, y: 0, width: 48, height: 48 });
  });

  it('a link cut out by the clip of an ancestor frame has no box where it is cut', () => {
    const raw = component([
      {
        type: 'frame',
        clip: true,
        width: 30,
        height: 10,
        layout: { type: 'row', gap: 0 },
        children: [
          box(open('https://in.example')),
          box(open('https://half.example')),
          box(open('https://out.example')),
        ],
      },
    ]);
    expect(draw(raw).links).toEqual([
      { box: { x: 0, y: 0, width: 20, height: 10 }, href: 'https://in.example' },
      { box: { x: 20, y: 0, width: 10, height: 10 }, href: 'https://half.example' },
    ]);
  });

  it('linkBoxesOf lists the nodes of a scene that carry an href', () => {
    const { root } = draw(component([box(open('https://a.org'))]));
    const nodes = [...walk(root)].filter((n) => (n as { href?: string }).href);
    expect(nodes).toHaveLength(1);
    expect(linkBoxesOf(root).map((l) => l.href)).toEqual(['https://a.org']);
  });
});
