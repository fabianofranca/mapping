import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CL1 (2.2, #4118): in a Table window pane scrolled down, the column header went out of view.
// `.data-grid` has `overflow-x: auto`, which makes it a scroll container on both axes: the sticky
// header stuck to a box that never scrolls vertically, while `.table-pane-body` is the one that does.
// jsdom does not measure layout: the test checks the CSS rules.

const read = (file: string): string => readFileSync(`src/theme/${file}`, 'utf8');
const rule = (css: string, selector: string): string => {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
};

describe('the header of a table in the Table window stays in view (2.2)', () => {
  it('the pane body is the scroller of both axes', () => {
    expect(rule(read('tableNavigator.css'), '.table-pane-body')).toMatch(
      /overflow:\s*auto/,
    );
  });

  it('the grid inside the pane is not a scroll container, so the sticky header follows the pane', () => {
    const grid = rule(read('tableNavigator.css'), '.table-pane-body .data-grid');
    expect(grid).toMatch(/overflow:\s*visible/);
  });

  it('the header is still sticky at the top of the grid', () => {
    const head = rule(read('details.css'), '.data-grid > .grid-head');
    expect(head).toMatch(/position:\s*sticky/);
    expect(head).toMatch(/top:\s*0/);
  });
});
