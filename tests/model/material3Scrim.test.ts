import { describe, expect, it } from 'vitest';
import { spec, text, typeOf } from '../support/material3Library';

// MI7 of stage #5513 (decision 24): the Material 3 `scrim` type, its fields, notices and docs. The drawing and the code
// hints over a mirror are in `tests/mcp/material3Scrim.test.ts`.

describe('the scrim type', () => {
  it('has a color field whose empty value is the scrim color at 32%', () => {
    const type = typeOf('scrim');
    const color = type.fields.find((f) => f.key === 'color');
    expect(color).toMatchObject({ type: 'enum' });
    expect(color).not.toHaveProperty('default');
    expect(color!.description).toContain('scrim.copy(alpha = 0.32f)');
    expect(text('components/scrim.json')).toContain('"alpha": 0.32');
    expect(text('docs/scrim.md')).toMatch(/mirror/);
  });

  it.each(['navigation-rail', 'navigation-drawer'])('notices of %s point to it', (id) => {
    const messages = (typeOf(id).notices ?? []).map((n) => n.message);
    expect(messages.join('\n')).not.toMatch(/no scrim|without the scrim/);
    expect(messages.join('\n')).toContain('`scrim`');
  });

  it.each(['bottom-sheet', 'navigation-drawer', 'navigation-rail'])(
    'docs/%s.md cites it',
    (id) => {
      expect(text(`docs/${id}.md`)).toContain('`scrim.md`');
    },
  );

  it('is in the components layer', () => {
    const layer = spec.layers.find((l) => l.id === 'components')!;
    expect(layer.annotationTypes.map((t) => t.id)).toContain('scrim');
  });
});
