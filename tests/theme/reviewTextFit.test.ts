import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CL1 (findings 8 and 9 of #2802, R23 visual pass): jsdom does not measure layout, so the test checks
// the rules. In the picker the tag of a changed/new/deleted perspective left the name 24-44 px; in the
// review rows "Perspective: <name>" was cut to "Perspe...".
const rule = (css: string, selector: string): string => {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
};

describe('perspective picker row', () => {
  const css = readFileSync('src/theme/editor.css', 'utf8');
  const tsx = readFileSync('src/ui/PerspectivePicker.tsx', 'utf8');

  it('the tag is on the second line, not in the trail that competes with the name', () => {
    const trail = tsx.slice(
      tsx.indexOf('perspective-row-trail'),
      tsx.indexOf('perspective-row-sub'),
    );
    expect(trail).not.toContain('perspective-row-tag');
    expect(tsx.slice(tsx.indexOf('perspective-row-sub'))).toContain(
      'perspective-row-tag',
    );
    expect(rule(css, '.perspective-row-sub')).toMatch(/grid-column:\s*2 \/ span 2/);
  });

  it('the tag never shrinks and the note cuts with an ellipsis next to it', () => {
    expect(css).toMatch(/\n\.perspective-row-tag \{\s*flex:\s*none;/);
    const note = rule(css, '.perspective-row-sub .perspective-row-note');
    expect(note).toMatch(/min-width:\s*0/);
    expect(note).toMatch(/text-overflow:\s*ellipsis/);
  });
});

describe('review row perspective line', () => {
  const css = readFileSync('src/theme/review.css', 'utf8');
  const tsx = readFileSync('src/ui/review/ReviewRow.tsx', 'utf8');

  it('does not shrink with the label and carries its full text in title', () => {
    expect(rule(css, '.review-row-perspective')).toMatch(/flex:\s*0 0 auto/);
    expect(tsx).toMatch(
      /review-row-perspective"\s+title=\{t\('review\.row\.perspective'/,
    );
  });

  it('the label has a floor, so it cannot reach 0 while the perspective stays whole', () => {
    expect(rule(css, '.review-row-label')).not.toMatch(/min-width:\s*0\s*;/);
  });
});
