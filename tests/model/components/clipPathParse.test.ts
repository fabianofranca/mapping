// Format 4, stage #3436 (CL1): `clipPath` on a `frame` (`{ d, viewBox, fillRule?, mirror? }`), clipping the
// frame's children to an arbitrary vector shape. The parser accepts and refuses exactly as decision 2 says.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';

type Raw = Record<string, unknown>;

const V4 = 'only allowed with formatVersion 4';
const SILHOUETTE = 'M0 0 H10 V10 H0 Z';

function file(template: unknown, version = 4): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 200, height: 100 },
    template,
  };
}

const clip = (extra: Raw = {}): Raw => ({ d: SILHOUETTE, viewBox: [10, 10], ...extra });

const framed = (clipPath: unknown, extra: Raw = {}): Raw => ({
  type: 'frame',
  width: 50,
  height: 20,
  clipPath,
  ...extra,
});

const root = (child: Raw): Raw => ({
  type: 'frame',
  layout: { type: 'none' },
  children: [child],
});

describe('clipPath on a frame: what the parser accepts', () => {
  it('accepts the whole shape of decision 2 on an inner frame', () => {
    const valid = framed(clip({ fillRule: 'evenodd', mirror: true }));
    expect(validateComponent(file(root(valid)))).toEqual([]);
    const parsed = parseComponent(file(root(valid)));
    expect(parsed.ok).toBe(true);
  });

  it('accepts only `d` and `viewBox` (`fillRule` and `mirror` are optional)', () => {
    expect(validateComponent(file(root(framed(clip()))))).toEqual([]);
  });

  it('accepts both fill rules', () => {
    for (const fillRule of ['nonzero', 'evenodd'])
      expect(validateComponent(file(root(framed(clip({ fillRule })))))).toEqual([]);
  });

  it('accepts `d` and `mirror` as expressions', () => {
    const expressions = framed(
      clip({
        d: { $switch: 'shape', cases: { a: 'M0 0 H1 V1 Z' } },
        mirror: { $field: 'flip' },
      }),
    );
    expect(validateComponent(file(root(expressions)))).toEqual([]);
    const field = framed(clip({ d: { $field: 'shape' } }));
    expect(validateComponent(file(root(field)))).toEqual([]);
    const concat = framed(clip({ d: { $concat: ['M0 0 ', { $field: 'shape' }] } }));
    expect(validateComponent(file(root(concat)))).toEqual([]);
  });

  it('is valid on the template root, which is a frame', () => {
    const template = {
      ...root({ type: 'rect', width: 10, height: 10 }),
      clipPath: clip(),
    };
    expect(validateComponent(file(template))).toEqual([]);
  });
});

describe('clipPath on a frame: what the parser refuses', () => {
  it('requires `d` and `viewBox`', () => {
    expect(validateComponent(file(root(framed({ viewBox: [10, 10] }))))).toEqual([
      'template.children[0].clipPath.d: required field',
    ]);
    expect(validateComponent(file(root(framed({ d: SILHOUETTE }))))).toEqual([
      'template.children[0].clipPath.viewBox: required field',
    ]);
    expect(validateComponent(file(root(framed({}))))).toEqual([
      'template.children[0].clipPath.d: required field',
      'template.children[0].clipPath.viewBox: required field',
    ]);
  });

  it('refuses a `viewBox` that is not a pair of positive numbers', () => {
    for (const viewBox of [[10], [0, 10], [10, -1], '10 10', [10, 'a']])
      expect(validateComponent(file(root(framed(clip({ viewBox })))))).toEqual([
        'template.children[0].clipPath.viewBox: expected [width, height] with positive numbers',
      ]);
  });

  it('refuses a `fillRule` outside nonzero and evenodd', () => {
    expect(validateComponent(file(root(framed(clip({ fillRule: 'both' })))))).toEqual([
      'template.children[0].clipPath.fillRule: expected one of: nonzero, evenodd',
    ]);
  });

  it('refuses a `fillRule` that is an expression (it is a literal)', () => {
    const errors = validateComponent(
      file(root(framed(clip({ fillRule: { $field: 'shape' } })))),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('template.children[0].clipPath.fillRule');
  });

  it('refuses a `d` that is not text or a text expression', () => {
    const errors = validateComponent(file(root(framed(clip({ d: 5 })))));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('template.children[0].clipPath.d');
  });

  it('refuses a `mirror` that is not a boolean or an expression', () => {
    const errors = validateComponent(file(root(framed(clip({ mirror: 'yes' })))));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('template.children[0].clipPath.mirror');
  });

  it('refuses another key inside the clip path, and a clip path that is not an object', () => {
    expect(validateComponent(file(root(framed(clip({ clip: true })))))).toEqual([
      'template.children[0].clipPath.clip: unknown key: clip',
    ]);
    expect(validateComponent(file(root(framed(SILHOUETTE))))).toEqual([
      'template.children[0].clipPath: expected an object',
    ]);
  });

  it('is only allowed with formatVersion 4, at the key path', () => {
    for (const version of [1, 2, 3])
      expect(validateComponent(file(root(framed(clip())), version))).toEqual([
        `template.children[0].clipPath: ${V4}`,
      ]);
  });

  it('is `unknown key: clipPath` on every node that is not a frame', () => {
    for (const type of ['rect', 'ellipse', 'text', 'path', 'image', 'icon']) {
      const node: Raw = { type, width: 10, height: 10, clipPath: clip() };
      if (type === 'text') node.text = 'a';
      if (type === 'path') Object.assign(node, { d: SILHOUETTE, viewBox: [10, 10] });
      if (type === 'image') node.src = 'a.png';
      if (type === 'icon') node.name = 'a';
      const errors = validateComponent(file(root(node)));
      expect(errors).toContain('template.children[0].clipPath: unknown key: clipPath');
    }
  });

  it('is `unknown key: clipPath` on a repeat, and on a slot', () => {
    const repeat = {
      type: 'repeat',
      field: 'rows',
      clipPath: clip(),
      template: { type: 'frame', width: 5, height: 5 },
    };
    expect(validateComponent(file(root(repeat)))).toContain(
      'template.children[0].clipPath: unknown key: clipPath',
    );
    const slot = { type: 'slot', width: 10, height: 10, clipPath: clip() };
    expect(validateComponent(file(root(slot)))).toContain(
      'template.children[0].clipPath: unknown key: clipPath',
    );
  });
});
