import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { Icon } from '../../src/ui/icons';
import { PERSPECTIVE_PATHS } from '../../src/utils/perspectiveGlyph';

// The notice pill's glyph is the app's `perspective` icon (stage #5127, LM7, decision 36).
describe('PERSPECTIVE_PATHS', () => {
  it('equals the paths of the perspective icon of the interface', () => {
    const { container } = render(<Icon name="perspective" />);
    const d = [...container.querySelectorAll('path')].map((p) => p.getAttribute('d'));
    expect(PERSPECTIVE_PATHS).toEqual(d);
  });
});
