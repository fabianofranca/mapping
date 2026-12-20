import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  layoutTrees,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { at, base, catalog, put } from '../support/material3Adoption';

// Decision 12 of #5511 (A1): in what a `hug` slot asks, a child whose `fill` main axis counts as a weight of 1
// counts by its own content measure, so a control in a list item's `trailing` slot keeps its own size.

interface Case {
  readonly typeId: string;
  readonly bare: number;
  readonly labeled: number;
}

const CASES: readonly Case[] = [
  { typeId: 'switch', bare: 52, labeled: 115 },
  { typeId: 'checkbox', bare: 48, labeled: 95 },
  { typeId: 'radio-button', bare: 24, labeled: 71 },
];

const laid = (c: Case, label: string | null) => {
  let p: Project = put(base(), {
    markingId: 'L',
    typeId: 'list-item',
    rect: { x: 0, y: 0, width: 360, height: 80 },
    values: { headlineContent: 'Title' } as NewComponentArgs['values'],
  });
  p = put(p, {
    markingId: 'C',
    typeId: c.typeId,
    parentId: 'L',
    slot: 'trailing',
    rect: { x: 300, y: 8, width: 40, height: 48 },
    values: { label } as NewComponentArgs['values'],
  });
  const out = layoutTrees(p, catalog, approximateMeasurer);
  return { rect: at(out.project, 'C'), messages: out.warnings };
};

describe('a control in the list item trailing slot keeps its own size', () => {
  for (const c of CASES) {
    for (const [name, label, width] of [
      ['without a label', null, c.bare],
      ['with a label', 'Wi-Fi', c.labeled],
    ] as const) {
      it(`${c.typeId} ${name} is ${width} wide`, () => {
        const { rect, messages } = laid(c, label);
        expect(rect.width).toBe(width);
        const codes = JSON.stringify(messages);
        expect(codes).not.toContain('engine.contentTooBig');
        expect(codes).not.toContain('engine.textZeroWidth');
      });
    }
  }
});
