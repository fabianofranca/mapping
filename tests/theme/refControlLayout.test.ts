import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// R24.15 (retest d): at 900 px the reference field button gets narrow and the target layer
// (`flex: none`) took the space of the name, which vanished ("P C…"). jsdom does not measure layout; the test
// checks the rule: the layer yields first (shrinks before the name) and is not rigid.

const css = readFileSync('src/theme/details.css', 'utf8');
const rule = (selector: string): string => {
  const start = css.indexOf(`\n${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
};

describe('reference field at narrow width', () => {
  it('the target layer shrinks before the name', () => {
    const layer = rule('.ref-control-layer');
    expect(layer).not.toMatch(/flex:\s*none/);
    expect(layer).toMatch(/flex:\s*0\s+\d{2,}\s+auto/);
    expect(layer).toMatch(/min-width:\s*0/);
  });

  // CL1 (finding 2 of #827): with factor 100 the name still lost ~0.3 px (shrink proportional to the
  // size) and came out "Plugin…". The layer factor is so much bigger than the name one that it loses nothing.
  it('the layer shrinks with a factor much bigger than the name one', () => {
    const shrink = Number(
      /flex:\s*0\s+(\d+)\s+auto/.exec(rule('.ref-control-layer'))?.[1],
    );
    expect(shrink).toBeGreaterThanOrEqual(100_000);
  });
});

// R24.14/R24.15 (finding 3.1 of #954): "(broken reference)" appeared cut ("(broken refer…")
// at 1280 and 900 px. The broken reference text wraps to a new line instead of being cut.
describe('broken reference cell', () => {
  it('the text wraps to a new line instead of being cut with an ellipsis', () => {
    const text = rule('.ref-control.is-broken .ref-control-text');
    expect(text).toMatch(/white-space:\s*normal/);
    expect(text).toMatch(/text-overflow:\s*clip/);
    // TE1: breaks between words (the whole "reference"); `anywhere` split it in the middle.
    expect(text).toMatch(/overflow-wrap:\s*break-word/);
    expect(text).not.toMatch(/overflow-wrap:\s*anywhere/);
  });
});

// CL1 (finding 1 of #827): in the `ref` cell of the table the ✕ of Clear (which also comes in a Tooltip
// anchor) took half of the cell and covered the label; the broken reference broke into 4 lines.
describe('ref cell of the table', () => {
  it('only the control anchor stretches; the icons do not (cell and Details field)', () => {
    expect(rule('.ref-field > .tooltip-anchor')).toMatch(/flex:\s*none/);
    expect(rule('.ref-field > .tooltip-anchor:first-child')).toMatch(/flex:\s*1/);
    expect(rule('.ref-field.ref-cell > .tooltip-anchor:first-child')).toMatch(
      /flex:\s*1 1 auto/,
    );
  });

  // CL2 (finding 1-R): the 216px minimum of the column made the table scroll horizontally.
  it('the control shrinks inside the cell, with no minimum width of its own, and the broken text breaks between words', () => {
    expect(rule('.ref-cell .ref-control')).toMatch(/min-width:\s*0/);
    expect(rule('.ref-cell .ref-control .ref-control-text')).toMatch(
      /white-space:\s*normal/,
    );
    const cellText = rule('.ref-cell .ref-control .ref-control-text');
    expect(cellText).toMatch(/overflow-wrap:\s*break-word/);
    expect(cellText).not.toMatch(/overflow-wrap:\s*anywhere/);
    // The `min-width: 0` takes the word out of the column minimum: the broken cell goes back to the content minimum.
    expect(rule('.ref-cell .ref-control.is-broken')).toMatch(/min-width:\s*min-content/);
    const cell = rule('.data-grid .grid-cell-value .ref-cell');
    expect(cell).toMatch(/flex-wrap:\s*wrap/);
    expect(cell).toMatch(/min-width:\s*0/);
  });
});

// TW2 (#4128): the columns' widths come from the content and the user (saved, or fitted by
// `TableGrid`, 64 px at least), so the cells carry no width floor of their own: the old floors
// (0.85 and 0.5 of `--size-grid-col-min`, from CD6 and CL1) made a narrowed column overflow its
// track. What does not fit ends in an ellipsis (a text field) or wraps (a reference cell).
describe('cells of the table take the column width the grid gives them', () => {
  it('no width floor from the grid-column token on the cells', () => {
    expect(css).not.toMatch(/\.data-grid[^{]*\{[^}]*--size-grid-col-min/);
  });

  it('the reference cell shrinks with its column', () => {
    expect(rule('.data-grid .grid-cell-value')).toMatch(/min-width:\s*0/);
    expect(rule('.data-grid .grid-cell-value .ref-cell')).toMatch(/min-width:\s*0/);
  });

  // CL2 (finding A2, R24.15): the text that goes past the field was cut without warning ("primeii"
  // instead of "primeiro"). As in the Tree name (5.1), what does not fit ends in an ellipsis; the
  // field hint (`title`) carries the whole value.
  it('text that goes past the field ends in an ellipsis, not cut without warning', () => {
    expect(rule('.data-grid .grid-cell-value .input')).toMatch(
      /text-overflow:\s*ellipsis/,
    );
  });
});
