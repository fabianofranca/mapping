import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tokenValue } from '../../src/theme/tokens';

// Stage #5731, decisions 11 and 56: the side badges of the Changes window read at 4.5:1 or
// better in both themes. The pair is what `review.css` actually declares for each state.

const css = readFileSync(resolve('src/theme/review.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

const RULES = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  selectors: m[1]!.split(',').map((s) => s.trim()),
  body: m[2]!,
}));

/** The token of `property` after every rule among `selectors`, applied in the order given. */
function declared(selectors: readonly string[], property: string): string {
  let out: string | undefined;
  for (const selector of selectors) {
    for (const rule of RULES.filter((r) => r.selectors.includes(selector))) {
      const found = new RegExp(`(?:^|;|\\s)${property}:\\s*var\\(--([a-z0-9-]+)\\)`).exec(
        rule.body,
      );
      if (found) out = found[1];
    }
  }
  if (out === undefined) throw new Error(`no ${property} for ${selectors.join(' ')}`);
  return out;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const BADGE = '.changes-row-side';
const STATES = ['none', 'ours', 'theirs', 'edited', 'mixed'] as const;
const ON_SELECTED = '.changes-row.is-selected .changes-row-side';

/** The badge of one state, on a plain row and on the selected one. */
const CASES = STATES.flatMap((state) => {
  const rules = [BADGE, `${BADGE}[data-merge-side='${state}']`];
  return [
    { name: `${state} badge`, rules },
    { name: `${state} badge on a selected row`, rules: [...rules, ON_SELECTED] },
  ];
});

describe.each(['light', 'dark'] as const)('side badges in the %s theme', (theme) => {
  it.each(CASES)('$name ≥ 4.5', ({ rules }) => {
    const text = tokenValue(declared(rules, 'color'), theme);
    const background = tokenValue(declared(rules, 'background'), theme);
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it('the Edited tag of a field reads too', () => {
    const rules = ['.merge-value', '.merge-value-tag'];
    const text = tokenValue(declared(rules, 'color'), theme);
    const background = tokenValue(declared(rules, 'background'), theme);
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it('a selected row changes the badge background, so the badge stays visible', () => {
    expect(declared([BADGE, ON_SELECTED], 'background')).toBe('color-bg');
  });
});
