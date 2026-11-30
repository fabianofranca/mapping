// DS1 of #3287: the engine resolves `font.decorationStyle` and a run's `decorationStyle` into the
// scene (`TextStyle`/`SceneTextRun.decorationStyle`, only `dotted` or `dashed`, only with a
// `decoration`); the measurement does not change.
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

function file(textKeys: Record<string, unknown>): ComponentFile {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'd',
    name: 'D',
    size: { width: 100, height: 40 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'text',
          name: 't',
          anchors: { left: 0, top: 0 },
          width: 100,
          height: 'hug',
          ...textKeys,
        },
      ],
    } as ComponentFile['template'],
  };
}

function build(f: ComponentFile, values: FieldValues = {}) {
  const { height } = measureComponent(
    f,
    values,
    { width: 100, height: null },
    { measure: approximateMeasurer },
  );
  const result = instantiate(
    f,
    values,
    { x: 0, y: 0, width: 100, height },
    { measure: approximateMeasurer },
  );
  const text = [...walk(result.root)].find((n): n is TextNode => n.type === 'text');
  if (!text) throw new Error('no text node');
  return { text, height, warnings: result.warnings };
}

const font = (extra: Record<string, unknown>) => ({ size: 12, ...extra });

describe('the node font.decorationStyle in the scene', () => {
  it('dotted with an underline is in the style', () => {
    const { text } = build(
      file({
        text: 'abc',
        font: font({ decoration: 'underline', decorationStyle: 'dotted' }),
      }),
    );
    expect(text.style.decoration).toBe('underline');
    expect(text.style.decorationStyle).toBe('dotted');
  });

  it('dashed with a line-through is in the style', () => {
    const { text } = build(
      file({
        text: 'abc',
        font: font({ decoration: 'line-through', decorationStyle: 'dashed' }),
      }),
    );
    expect(text.style.decorationStyle).toBe('dashed');
  });

  it('solid, an absent style, or no decoration leave no decorationStyle in the scene', () => {
    const cases = [
      font({ decoration: 'underline', decorationStyle: 'solid' }),
      font({ decoration: 'underline' }),
      font({ decoration: 'none', decorationStyle: 'dotted' }),
      font({ decorationStyle: 'dashed' }),
    ];
    for (const f of cases) {
      const { text } = build(file({ text: 'abc', font: f }));
      expect('decorationStyle' in text.style).toBe(false);
    }
  });

  it('a style from an expression that is not one of the three draws solid, with no warning', () => {
    const { text, warnings } = build(
      file({
        text: 'abc',
        font: font({ decoration: 'underline', decorationStyle: { $field: 's' } }),
      }),
      { s: 'wavy' },
    );
    expect('decorationStyle' in text.style).toBe(false);
    expect(warnings).toEqual([]);
  });

  it('a style by expression resolves with the field value', () => {
    const { text } = build(
      file({
        text: 'abc',
        font: font({ decoration: 'underline', decorationStyle: { $field: 's' } }),
      }),
      { s: 'dashed' },
    );
    expect(text.style.decorationStyle).toBe('dashed');
  });
});

describe('a run and decorationStyle', () => {
  it('takes the style of the node font', () => {
    const { text } = build(
      file({
        font: font({ decoration: 'underline', decorationStyle: 'dotted' }),
        runs: [{ text: 'a' }, { text: 'b' }],
      }),
    );
    expect(text.runs?.map((r) => r.decoration)).toEqual(['underline', 'underline']);
    expect(text.runs?.map((r) => r.decorationStyle)).toEqual(['dotted', 'dotted']);
  });

  it('its own style overrides the node one, also with the decoration from the node', () => {
    const { text } = build(
      file({
        font: font({ decoration: 'underline', decorationStyle: 'dotted' }),
        runs: [{ text: 'a', decorationStyle: 'dashed' }, { text: 'b' }],
      }),
    );
    expect(text.runs?.[0]?.decoration).toBe('underline');
    expect(text.runs?.[0]?.decorationStyle).toBe('dashed');
    expect(text.runs?.[1]?.decorationStyle).toBe('dotted');
  });

  it('its own solid overrides a dotted node style and leaves nothing in the scene', () => {
    const { text } = build(
      file({
        font: font({ decoration: 'underline', decorationStyle: 'dotted' }),
        runs: [{ text: 'a', decorationStyle: 'solid' }],
      }),
    );
    expect('decorationStyle' in (text.runs?.[0] ?? {})).toBe(false);
  });

  it('a run with its own decoration and style', () => {
    const { text } = build(
      file({
        font: font({}),
        runs: [
          { text: 'a', decoration: 'line-through', decorationStyle: 'dashed' },
          { text: 'b', decorationStyle: 'dotted' },
        ],
      }),
    );
    expect(text.runs?.[0]?.decorationStyle).toBe('dashed');
    // no decoration on the run nor on the node: the style has no effect
    expect('decorationStyle' in (text.runs?.[1] ?? {})).toBe(false);
  });

  it('an invalid value from an expression draws solid, with no warning', () => {
    const { text, warnings } = build(
      file({
        font: font({}),
        runs: [{ text: 'a', decoration: 'underline', decorationStyle: { $field: 's' } }],
      }),
      { s: 'wavy' },
    );
    expect('decorationStyle' in (text.runs?.[0] ?? {})).toBe(false);
    expect(warnings).toEqual([]);
  });
});

describe('the measurement does not change', () => {
  const content = 'a long text that wraps over several lines in the box';

  it('plain text: the same size with and without the style', () => {
    const plain = build(file({ text: content, font: font({ decoration: 'underline' }) }));
    const styled = build(
      file({
        text: content,
        font: font({ decoration: 'underline', decorationStyle: 'dashed' }),
      }),
    );
    expect(styled.height).toBe(plain.height);
  });

  it('runs: the same size with and without the style', () => {
    const runs = [
      { text: 'Some words in ' },
      { text: 'a dotted run', size: 16 },
      { text: ' ok' },
    ];
    const plain = build(file({ font: font({ decoration: 'underline' }), runs }));
    const styled = build(
      file({
        font: font({ decoration: 'underline', decorationStyle: 'dotted' }),
        runs: runs.map((r) => ({ ...r, decorationStyle: 'dashed' })),
      }),
    );
    expect(styled.height).toBe(plain.height);
    expect(styled.text.runLayout).toEqual(plain.text.runLayout);
  });

  it('$lines of the node gives the same count', () => {
    const linesOf = (style: boolean): string | undefined => {
      const f = file({
        name: 'msg',
        text: content,
        font: font({
          decoration: 'underline',
          ...(style ? { decorationStyle: 'dotted' } : {}),
        }),
      });
      const tpl = f.template as unknown as { children: unknown[] };
      tpl.children.push({
        type: 'text',
        name: 'count',
        anchors: { left: 0, top: 30 },
        width: 100,
        height: 10,
        text: { $lines: 'msg' },
      });
      const result = instantiate(
        f,
        {},
        { x: 0, y: 0, width: 100, height: 60 },
        { measure: approximateMeasurer },
      );
      return [...walk(result.root)]
        .filter((n): n is TextNode => n.type === 'text')
        .find((n) => n.name === 'count')?.text;
    };
    expect(linesOf(true)).toBe(linesOf(false));
    expect(Number(linesOf(true))).toBeGreaterThan(1);
  });
});
