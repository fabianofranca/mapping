// The test library of the decoration-style stage (`tests/fixtures/decoration-style`, script R66): the
// package passes `validateLibrary` with no errors and no warnings, and the scenes carry the styles
// that R66 expects (a solid line adds no `decorationStyle`; `none` draws no line; a run overrides the
// node). Text is measured with the `approximateMeasurer`; R66 checks the pixels with the real fonts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseComponentText } from '../../src/model/components/parseComponent';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { walk, type TextNode } from '../../src/model/components/scene';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { parseSpecText } from '../../src/model/spec';

const DIR = 'tests/fixtures/decoration-style';
const SPEC = 'decoration-style.spec.json';
const PATHS = [SPEC, 'components/styled-label.json', 'components/styled-runs.json'];

const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');
const pack = (): LibraryFile[] => PATHS.map((path) => ({ path, text: read(path) }));

function textOf(path: string, values: Record<string, unknown>): TextNode {
  const parsed = parseComponentText(read(path));
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  const { root } = instantiate(
    parsed.component,
    { ...parsed.component.preview, ...values } as never,
    {
      x: 0,
      y: 0,
      width: parsed.component.size.width,
      height: parsed.component.size.height,
    },
    { measure: approximateMeasurer },
  );
  const node = [...walk(root)].find((n) => n.name === 'fill') as TextNode | undefined;
  if (node === undefined) throw new Error('no node fill');
  return node;
}

const LABEL = 'components/styled-label.json';

describe('decoration-style test library', () => {
  it('the specialization parses as formatVersion 24 with its two types', () => {
    const result = parseSpecText(read(SPEC));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.formatVersion).toBe(24);
    const types = result.spec.layers.flatMap((l) => l.annotationTypes.map((t) => t.id));
    expect(types).toEqual(['styled-label', 'styled-runs']);
  });

  it('the package validates with zero errors and zero warnings', () => {
    const report = validateLibrary({ files: pack() });
    expect(report.errors.map((i) => `${i.file} ${i.path}: ${i.message}`)).toEqual([]);
    expect(report.warnings.map((i) => `${i.file} ${i.path}: ${i.message}`)).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it('the preview is a dotted underline at size 28', () => {
    const node = textOf(LABEL, {});
    expect(node.style.fontSize).toBe(28);
    expect(node.style.decoration).toBe('underline');
    expect(node.style.decorationStyle).toBe('dotted');
  });

  it('a solid style adds no decorationStyle to the scene', () => {
    const style = textOf(LABEL, { style: 'solid' }).style;
    expect(style.decoration).toBe('underline');
    expect(style.decorationStyle).toBeUndefined();
  });

  it('dashed and the line-through with a dotted style reach the scene', () => {
    expect(textOf(LABEL, { style: 'dashed' }).style.decorationStyle).toBe('dashed');
    const strike = textOf(LABEL, { line: 'line-through', style: 'dotted' }).style;
    expect([strike.decoration, strike.decorationStyle]).toEqual([
      'line-through',
      'dotted',
    ]);
  });

  it('a line of none draws no decoration even with a dotted style', () => {
    const style = textOf(LABEL, { line: 'none', style: 'dotted' }).style;
    expect(style.decoration).toBeUndefined();
    expect(style.decorationStyle).toBeUndefined();
  });

  it('the runs carry their own styles: plain, dotted, plain, dashed', () => {
    const node = textOf('components/styled-runs.json', {});
    expect(
      (node.runs ?? []).map((r) => [r.text, r.decoration, r.decorationStyle]),
    ).toEqual([
      ['Plain ', undefined, undefined],
      ['dotted', 'underline', 'dotted'],
      [' and ', undefined, undefined],
      ['dashed', 'underline', 'dashed'],
    ]);
  });

  it('the runs wrap to two lines and the dashed piece is on the second', () => {
    const node = textOf('components/styled-runs.json', {});
    const lines = node.runLayout?.lines.map((line) =>
      line.pieces.map((p) => p.text).join(''),
    );
    expect(lines?.length).toBe(2);
    expect(lines?.[1]).toContain('dashed');
  });
});
