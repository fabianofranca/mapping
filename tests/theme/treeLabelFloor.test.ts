import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CL1 (finding 5.1 of #1533): at 900×720 with Tree, Proposals and Details open the Tree ended up with
// 156 px and the `.tree-label` of Form, Age and Register had width 0, with no ellipsis. jsdom
// does not measure layout; the test checks the rule: the name has a floor (and still cuts with an ellipsis).
const css = readFileSync('src/theme/panels.css', 'utf8');
const start = css.indexOf('\n.tree-label {');
const rule = css.slice(start, css.indexOf('}', start));

describe('name in the narrow tree', () => {
  it('has a width floor by the column token on its item, instead of being able to reach 0', () => {
    expect(start).toBeGreaterThanOrEqual(0);
    const itemStart = css.indexOf('\n.tree-item {');
    const item = css.slice(itemStart, css.indexOf('}', itemStart));
    expect(item).toMatch(/min-width:\s*calc\(var\(--size-grid-col-min\)\s*\*\s*0\.5\)/);
  });

  it('what goes past the floor is still cut with an ellipsis', () => {
    expect(rule).toMatch(/overflow:\s*hidden/);
    expect(rule).toMatch(/text-overflow:\s*ellipsis/);
  });
});

// R70.11.1 of #3397: with the floor on the label (48 px) and the item narrower than it (34 px at 900 px), the item's
// `overflow: hidden` cut the label ("Seco") before its own ellipsis showed. The floor belongs to the item, and the
// label shrinks inside it, so the ellipsis is always inside the visible box.
describe('name that does not fit the narrow tree item', () => {
  const itemStart = css.indexOf('\n.tree-item {');
  const item = css.slice(itemStart, css.indexOf('}', itemStart));

  it('the item keeps the floor and the label shrinks inside it', () => {
    expect(item).toMatch(/min-width:\s*calc\(var\(--size-grid-col-min\)\s*\*\s*0\.5\)/);
    expect(rule).toMatch(/min-width:\s*0\s*;/);
    expect(rule).toMatch(/text-overflow:\s*ellipsis/);
  });
});

// R70.11.1 of #3350 (CL2): the padlock and the ⋯ button took 52 px of the row even while hidden; at 900 px the
// Tree is ~171 px wide and a nested name was left with 28 px. They sit over the row's end now and the item
// reserves their room only while they show. jsdom has no layout: the real measure is `tests/e2e/cl2TreeName.spec.ts`.
describe("row actions do not take the name's width while hidden", () => {
  it('are out of the flow, over the row', () => {
    const at = css.indexOf('\n.tree-actions {');
    const actions = css.slice(at, css.indexOf('}', at));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(actions).toMatch(/position:\s*absolute/);
    const rowAt = css.indexOf('\n.tree-row {');
    expect(css.slice(rowAt, css.indexOf('}', rowAt))).toMatch(/position:\s*relative/);
  });

  it('the item reserves their room only on hover, focus, the current row or a lock that is on', () => {
    expect(css).toMatch(/\.tree-row:hover \.tree-item,[\s\S]*?padding-right:/);
    expect(css).toMatch(
      /\.tree-row:has\(\.tree-lock-on, \.tree-lock-inherited\) \.tree-item/,
    );
  });
});
