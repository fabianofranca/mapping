// INT of #4300 (the integrated delivery): what only the three workstreams together prove. B2's `markup` run item
// (inline formats) and C2's mention chip in the `markdown` item both expand in `expandRepeats`, and both touch
// `components/tokens.ts`; a merge-back that dropped one of them fails here.
import { describe, expect, it } from 'vitest';
import type {
  ComponentFile,
  FieldValues,
} from '../../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../../src/model/components/instantiate';
import { walk, type TextNode } from '../../../src/model/components/scene';
import * as tokens from '../../../src/model/components/tokens';
import type { SpecInlineFormat } from '../../../src/model/inlineFormats';

const HTML: SpecInlineFormat = {
  id: 'html',
  tags: {
    b: { style: { weight: 700 } },
    hot: { style: { color: { $token: 'ink-hot' } } },
  },
};

const ANA = {
  email: 'ana@example.com',
  name: 'Ana',
  initials: 'A',
  color: 'purple',
  person: 'p-ana',
  photo: 'ana.webp',
};

const STORED = 'Ask @[ana@example.com] now';

const VALUES = {
  text: 'Ask @Ana now',
  '$mentionText.text': STORED,
  $mentionFaces: [ANA],
} as unknown as FieldValues;

const RUNS = [
  { text: 'Fixed ' },
  { markup: '<b>bold</b> and @[ana@example.com]', format: 'html' },
  { text: ' | ' },
  { markdown: { $field: 'text' } },
];

function file(formats: readonly SpecInlineFormat[] = [HTML]): ComponentFile {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 60 },
    resolvedInlineFormats: formats,
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'text',
          anchors: { left: 0, top: 0 },
          width: 600,
          height: 'hug',
          runs: RUNS,
          font: { size: 14, lineHeight: 16.8 },
          color: '#102030',
        },
      ],
    },
  } as unknown as ComponentFile;
}

function drawn(component: ComponentFile): TextNode {
  const options = { measure: approximateMeasurer };
  const { height } = measureComponent(
    component,
    VALUES,
    { width: 600, height: null },
    options,
  );
  const { root } = instantiate(
    component,
    VALUES,
    { x: 0, y: 0, width: 600, height },
    options,
  );
  return [...walk(root)].filter((n): n is TextNode => n.type === 'text')[0]!;
}

describe('the markup item and the mention chip in one text node', () => {
  it('expands both items: the chip only in the markdown item, the markup text keeps @[…] as text', () => {
    const node = drawn(file());
    const runs = node.runs ?? [];
    const chips = runs.filter((r) => r.avatar !== undefined);
    expect(chips.map((r) => r.text)).toEqual(['Ana']);
    expect(chips[0]!.avatar).toMatchObject({ initials: 'A', person: 'p-ana' });
    const text = runs.map((r) => r.text).join('');
    expect(text).toBe('Fixed bold and @[ana@example.com] | Ask Ana now');
    const bold = runs.find((r) => r.text === 'bold');
    expect(bold?.fontWeight).toBe(700);
    expect(runs.find((r) => r.text === 'Fixed ')?.fontWeight).not.toBe(700);
  });

  it('applyTokens resolves the $token of an attached inline format and withAlpha is still exported', () => {
    const resolved = tokens.applyTokens(file(), { 'ink-hot': '#ff0000' });
    expect(resolved.resolvedInlineFormats?.[0]?.tags.hot?.style).toEqual({
      color: '#ff0000',
    });
    expect(typeof tokens.withAlpha).toBe('function');
    expect(tokens.withAlpha('#102030', 0.5)).toMatch(/^#|^rgba?\(/);
  });
});
