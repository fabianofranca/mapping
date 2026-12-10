import { describe, expect, it } from 'vitest';
import { PERSON_COLORS, PERSON_DRAWING_COLORS } from '../../src/model/people';
import { tokenValue } from '../../src/theme/tokens';

// A component drawing does not follow the app theme (stage #4537, decision 6): its avatar colors are the
// `light` values of the `color-avatar-<name>` tokens, tied here so the two never drift apart.

describe('PERSON_DRAWING_COLORS', () => {
  it.each(PERSON_COLORS)('%s equals the light value of its avatar token', (color) => {
    expect(PERSON_DRAWING_COLORS[color]).toBe(
      tokenValue(`color-avatar-${color}`, 'light'),
    );
  });

  it('has exactly the eight avatar colors', () => {
    expect(Object.keys(PERSON_DRAWING_COLORS).sort()).toEqual([...PERSON_COLORS].sort());
  });
});
