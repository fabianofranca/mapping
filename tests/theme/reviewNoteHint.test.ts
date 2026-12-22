import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CL1 (R13.12 of stage #5702): the note hint shares a wrapping row with the decision buttons. jsdom
// does not measure layout, so the test checks the rule: with a flex basis of 0 the hint never wraps
// and is squeezed into what the buttons leave, one word per line.
describe('review note hint', () => {
  const css = readFileSync('src/theme/review.css', 'utf8');

  it('takes its own line when it does not fit beside the buttons', () => {
    const start = css.indexOf('\n.review-note-hint {');
    expect(start).toBeGreaterThanOrEqual(0);
    const rule = css.slice(start, css.indexOf('}', start));
    expect(rule).toMatch(/flex:\s*1 1 auto;/);
  });
});
