// MF3: inherited color (`provide` on the slot and `$provided` on the child, format 4) — validator.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import { validateComponent } from '../../../src/model/components/parseComponent';

const V4 = 'only allowed with formatVersion 4';

function withChild(child: Record<string, unknown>, version = 4): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 40 },
    template: { type: 'frame', children: [child] },
  };
}

const slot = (extra: Record<string, unknown> = {}) => ({ type: 'slot', ...extra });
const text = (color: unknown) => ({ type: 'text', text: 'x', color });

describe('provide on the slot (decision 8)', () => {
  it('applies to the slot, in v4, with text, number or expression', () => {
    const provide = {
      'content-color': { $token: 'on-primary' },
      size: 12,
      label: { $field: 'ink', default: '#111' },
      mixed: { $concat: ['a', 1] },
    };
    expect(validateComponent(withChild(slot({ provide })))).toEqual([]);
  });

  it('in v1 to v3 it is only allowed with formatVersion 4, at the key path', () => {
    for (const version of [1, 2, 3])
      expect(
        validateComponent(withChild(slot({ provide: { ink: '#fff' } }), version)),
      ).toEqual([`template.children[0].provide: ${V4}`]);
  });

  it('only the slot, the component node and the frame offer: on another node it is an unknown key', () => {
    const unknown = ['template.children[0].provide: unknown key: provide'];
    for (const node of [
      { type: 'rect' },
      { type: 'ellipse' },
      { type: 'text', text: 'x' },
      { type: 'path', d: 'M0 0', viewBox: [10, 10] },
      { type: 'image', src: 'a.png' },
      { type: 'icon', name: 'a' },
      { type: 'repeat', count: 1, template: { type: 'frame' } },
    ])
      expect(validateComponent(withChild({ ...node, provide: { ink: '#fff' } }))).toEqual(
        unknown,
      );
  });

  it('an empty name is an error; the value is checked at its own path', () => {
    expect(validateComponent(withChild(slot({ provide: { '': '#fff' } })))).toEqual([
      'template.children[0].provide: empty name',
    ]);
    expect(validateComponent(withChild(slot({ provide: { ink: true } })))).toEqual([
      'template.children[0].provide.ink: expected text or a number',
    ]);
    expect(validateComponent(withChild(slot({ provide: 'ink' })))).toEqual([
      'template.children[0].provide: expected an object',
    ]);
  });
});

describe('$provided on the child (decision 8)', () => {
  it('applies wherever an Expr applies, with default (which is also an Expr)', () => {
    const read = { $provided: 'content-color', default: { $token: 'on-surface' } };
    expect(validateComponent(withChild(text(read)))).toEqual([]);
    expect(validateComponent(withChild({ type: 'rect', fill: read }))).toEqual([]);
  });

  it('only applies in a color position: what changes geometry does not inherit', () => {
    const msg = '$provided is only valid where a color is expected';
    expect(
      validateComponent(
        withChild({ type: 'rect', width: { $provided: 'w', default: 10 } }),
      ),
    ).toEqual([`template.children[0].width: ${msg}`]);
    expect(
      validateComponent(
        withChild({ type: 'text', text: { $provided: 't', default: 'x' } }),
      ),
    ).toEqual([`template.children[0].text: ${msg}`]);
  });

  it('without a name (or empty) is an error', () => {
    const msg = 'expected the name of the provided color (non-empty text)';
    expect(validateComponent(withChild(text({ $provided: '' })))).toEqual([
      `template.children[0].color.$provided: ${msg}`,
    ]);
    expect(validateComponent(withChild(text({ default: '#fff' })))).not.toEqual([]);
    expect(validateComponent(withChild(text({ $provided: 3 })))).toEqual([
      `template.children[0].color.$provided: ${msg}`,
    ]);
  });

  it('an unknown key alongside is an error', () => {
    expect(validateComponent(withChild(text({ $provided: 'a', other: 1 })))).toEqual([
      'template.children[0].color.other: unknown key: other',
    ]);
  });

  it('the image src is still restricted', () => {
    expect(
      validateComponent(withChild({ type: 'image', src: { $provided: 'a' } })),
    ).toEqual([
      'template.children[0].src: src only accepts literal text or { "$field": "<field>" }',
    ]);
  });

  it('in v1 to v3 it is only allowed with formatVersion 4, at the key path', () => {
    for (const version of [1, 2, 3]) {
      const issues = validateComponent(
        withChild(text({ $provided: 'a', default: '#fff' }), version),
      );
      expect(issues).toContain(`template.children[0].color.$provided: ${V4}`);
    }
  });
});

describe('provide on the frame (decision 7 of #3286)', () => {
  const frame = (extra: Record<string, unknown> = {}) => ({ type: 'frame', ...extra });

  it('applies to a child frame, in v4, with text, number or expression', () => {
    const provide = {
      state: { $field: 'state', default: 'enabled' },
      size: 12,
      tint: { $token: 'on-primary' },
    };
    expect(validateComponent(withChild(frame({ provide })))).toEqual([]);
  });

  it('applies to the template root', () => {
    const component = {
      format: COMPONENT_FORMAT,
      formatVersion: 4,
      id: 'c',
      name: 'C',
      size: { width: 100, height: 40 },
      template: { type: 'frame', provide: { state: 'on' }, children: [] },
    };
    expect(validateComponent(component)).toEqual([]);
    expect(
      validateComponent({
        ...component,
        formatVersion: 3,
        template: { ...component.template },
      }),
    ).toEqual([`template.provide: ${V4}`]);
  });

  it("applies to a repeat's template frame", () => {
    const repeat = {
      type: 'repeat',
      field: 'rows',
      template: { type: 'frame', provide: { state: { $field: 'state' } } },
    };
    expect(validateComponent(withChild(repeat))).toEqual([]);
  });

  it('in v1 to v3 it is only allowed with formatVersion 4, at the key path', () => {
    for (const version of [1, 2, 3])
      expect(
        validateComponent(withChild(frame({ provide: { ink: '#fff' } }), version)),
      ).toEqual([`template.children[0].provide: ${V4}`]);
  });

  it('an empty name, a bad value and a non-object are errors at their own paths', () => {
    expect(validateComponent(withChild(frame({ provide: { '': '#fff' } })))).toEqual([
      'template.children[0].provide: empty name',
    ]);
    expect(validateComponent(withChild(frame({ provide: { ink: true } })))).toEqual([
      'template.children[0].provide.ink: expected text or a number',
    ]);
    expect(validateComponent(withChild(frame({ provide: 'ink' })))).toEqual([
      'template.children[0].provide: expected an object',
    ]);
  });
});
