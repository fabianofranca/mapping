import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CL1 (findings 8 and 9 of #2802, R23 visual pass): jsdom does not measure layout, so the test checks
// the rules. In the picker the tag of a changed/new/deleted perspective left the name 24-44 px; in the
// review rows "Perspective: <name>" was cut to "Perspe..."; CL2 (finding 6 of the CL1 retest) moved it to its own wrapping line.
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

  it('the perspective line sits on its own row of the name column and wraps instead of being cut', () => {
    expect(tsx).toMatch(/review-row-with-perspective/);
    const row = rule(css, '.review-row-with-perspective');
    expect(row).toMatch(/height:\s*auto/);
    expect(row).toMatch(/min-height:\s*var\(--row-height\)/);
    expect(rule(css, '.review-row-with-perspective .review-row-name')).toMatch(
      /flex-wrap:\s*wrap/,
    );
    const line = rule(css, '.review-row-perspective');
    expect(line).toMatch(/flex:\s*1 0 100%/);
    expect(line).toMatch(/white-space:\s*normal/);
    expect(line).toMatch(/overflow-wrap:\s*anywhere/);
    expect(line).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('carries its full text in title', () => {
    expect(tsx).toMatch(
      /review-row-perspective"\s+title=\{t\('review\.row\.perspective'/,
    );
  });
});
