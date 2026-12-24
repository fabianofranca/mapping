// B2 (#5444, delivery #5441, decisions 21 and 23): `layout.scroll` on a `row`/`column`/`grid` slot: parse and its four errors.
import { describe, expect, it } from 'vitest';
import {
  COMPONENT_FORMAT,
  COMPONENT_FORMAT_VERSION_SCROLL_CONDITION,
} from '../../../src/model/components/componentFormat';
import { validateComponent } from '../../../src/model/components/parseComponent';
import { resolveSlotLayout } from '../../../src/model/components/arrange';
import type { SlotTemplate } from '../../../src/model/components/componentFormat';

type Json = Record<string, unknown>;
const PATH = 'template.children[0].layout.scroll';

function file(layout: Json, formatVersion = 4): Json {
  return {
    format: COMPONENT_FORMAT,
    formatVersion,
    id: 'c',
    name: 'C',
    size: { width: 300, height: 100 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [{ type: 'slot', id: 'items', layout }],
    },
  };
}
const issues = (layout: Json, version = 4): string[] =>
  validateComponent(file(layout, version) as never);

describe('scroll: validation', () => {
  it('accepts a literal boolean on a row, a column and a grid', () => {
    expect(issues({ type: 'row', scroll: true })).toEqual([]);
    expect(issues({ type: 'column', scroll: false })).toEqual([]);
    expect(issues({ type: 'grid', columns: 2, scroll: true })).toEqual([]);
  });

  it('refuses it on a none layout', () => {
    expect(issues({ type: 'none', scroll: true })).toContain(
      `${PATH}: scroll needs a row, column or grid layout`,
    );
  });

  it('accepts `false` on a none layout, as no key', () => {
    expect(issues({ type: 'none', scroll: false })).toEqual([]);
  });

  it('refuses it on a frame', () => {
    const f = file({ type: 'row' });
    (f.template as Json).layout = { type: 'row', scroll: true };
    expect(validateComponent(f as never)).toContain(
      'template.layout.scroll: scroll is only valid on a slot',
    );
  });

  it('refuses a value that is not a literal boolean', () => {
    const at = `${PATH}: expected true or false`;
    expect(issues({ type: 'row', scroll: 'yes' })).toContain(at);
  });

  it('refuses an expression before the version that reads one (SC1 of #5674)', () => {
    expect(issues({ type: 'row', scroll: { $field: 'x' } })).toContain(
      `${PATH}: only allowed with formatVersion ${COMPONENT_FORMAT_VERSION_SCROLL_CONDITION}`,
    );
  });

  it('is only allowed with formatVersion 4', () => {
    expect(issues({ type: 'row', scroll: true }, 3)).toContain(
      `${PATH}: only allowed with formatVersion 4`,
    );
  });
});

describe('scroll: the resolved layout', () => {
  const slotWith = (layout: Json): SlotTemplate => ({ type: 'slot', layout }) as never;
  it('is true only with a literal true on a flow or grid slot', () => {
    expect(resolveSlotLayout(slotWith({ type: 'row', scroll: true }), {}).scroll).toBe(
      true,
    );
    expect(
      resolveSlotLayout(slotWith({ type: 'row', scroll: false }), {}).scroll,
    ).toBeUndefined();
    expect(resolveSlotLayout(slotWith({ type: 'row' }), {}).scroll).toBeUndefined();
  });

  it('is ignored with wrap (a wrapped line has no scroll axis)', () => {
    expect(
      resolveSlotLayout(slotWith({ type: 'row', wrap: 'wrap', scroll: true }), {}).scroll,
    ).toBeUndefined();
  });
});
