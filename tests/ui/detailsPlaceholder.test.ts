// B3 (#5107, decisions 2, 4 and 10 of #5100): what Details lists. A `$style` field shows only with a style; `$any` shows
// the field when either condition holds; the size fields are not listed; an empty `string` field carries its placeholder.
import { describe, expect, it } from 'vitest';
import {
  detailsFieldDisplay,
  hiddenSizeFields,
  placeholderOf,
} from '../../src/ui/detailsFields';
import type { SpecField } from '../../src/model';

const fields = [
  { key: 'title', type: 'string', placeholder: 'Title' },
  { key: 'card', type: 'enum', values: ['light', 'dark'], default: 'light' },
  { key: 'icon', type: 'string', visibleWhen: { $style: true } },
  {
    key: 'accent',
    type: 'string',
    visibleWhen: { $any: [{ card: ['dark'] }, { $style: true }] },
  },
  { key: 'width', type: 'number' },
  { key: 'height', type: 'number' },
] as unknown as SpecField[];

const keys = (d: ReturnType<typeof detailsFieldDisplay>) =>
  d.items.flatMap((i) =>
    i.kind === 'field' ? [i.field.key] : i.fields.map((f) => f.key),
  );

describe('Details field list', () => {
  const sizes = new Set(['width', 'height']);

  it('a $style field shows only with a style', () => {
    expect(
      keys(detailsFieldDisplay({ fields }, {}, new Set(), false, sizes)),
    ).not.toContain('icon');
    expect(keys(detailsFieldDisplay({ fields }, {}, new Set(), true, sizes))).toContain(
      'icon',
    );
  });

  it('$any shows the field when either condition holds', () => {
    const none = keys(
      detailsFieldDisplay({ fields }, { card: 'light' }, new Set(), false, sizes),
    );
    expect(none).not.toContain('accent');
    const byCard = keys(
      detailsFieldDisplay({ fields }, { card: 'dark' }, new Set(), false, sizes),
    );
    expect(byCard).toContain('accent');
    const byStyle = keys(
      detailsFieldDisplay({ fields }, { card: 'light' }, new Set(), true, sizes),
    );
    expect(byStyle).toContain('accent');
  });

  it('the size fields are not listed', () => {
    const shown = keys(detailsFieldDisplay({ fields }, {}, new Set(), true, sizes));
    expect(shown).not.toContain('width');
    expect(shown).not.toContain('height');
    expect(shown).toContain('title');
  });

  it('a size field with a pending item or a review mark (`keep`) stays listed', () => {
    const hidden = hiddenSizeFields(sizes, new Set(['width']));
    expect([...hidden]).toEqual(['height']);
    const shown = keys(
      detailsFieldDisplay({ fields }, {}, new Set(['width']), true, hidden),
    );
    expect(shown).toContain('width');
    expect(shown).not.toContain('height');
  });

  it('a string field carries its placeholder; a field without one gives none', () => {
    expect(placeholderOf(fields[0] as never)).toBe('Title');
    expect(placeholderOf(fields[2] as never)).toBeUndefined();
  });
});
