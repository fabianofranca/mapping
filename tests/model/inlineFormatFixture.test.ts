// B4 of #4300 (workstream B, #4558): the package `tests/fixtures/inline-format` is a valid library at level 3, and each
// marking of the R109 script draws what the script says (the tagged `string`, no runs, sizes or icon paths on disk).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ComponentFile } from '../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../src/model/components/instantiate';
import { loadLibrary } from '../../src/model/components/library';
import { walk, type TextNode } from '../../src/model/components/scene';
import { validateLibrary } from '../../src/model/library';

const ROOT = join(__dirname, '../fixtures/inline-format');
const PATHS = [
  'inline-format.spec.json',
  'components/decorated-text.json',
  'components/hand-runs.json',
  'icons/icons.json',
];
const read = () =>
  PATHS.map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }));
const SPEC = 'inline-format.spec.json';

type Run = Record<string, unknown>;

function drawn(
  component: ComponentFile,
  text: string,
): { runs: Run[]; width: number; height: number } {
  const options = { measure: approximateMeasurer };
  const values = { text, color: '#C62828', name: 'star' };
  const size = measureComponent(component, values, { width: 240, height: null }, options);
  const { root } = instantiate(
    component,
    values,
    { x: 0, y: 0, width: 240, height: size.height },
    options,
  );
  const node = [...walk(root)].find((n): n is TextNode => n.type === 'text')!;
  return { runs: node.runs as unknown as Run[], ...size };
}

const component = (typeId: string, files = read()): ComponentFile =>
  loadLibrary(files).types.find((t) => t.id === typeId)!.component!;

describe('the inline-format package', () => {
  it('is valid at level 3, at the specialization formatVersion 40', () => {
    const report = validateLibrary({ specPath: SPEC, files: read() });
    expect(report.errors).toEqual([]);
    expect(report.summary.level).toBe(3);
    expect(report.spec?.formatVersion).toBe(40);
    expect(report.spec?.inlineFormats?.map((f) => f.id)).toEqual(['html', 'bbcode']);
  });

  it('draws bold and a link', () => {
    const { runs } = drawn(
      component('decorated-text'),
      'Read <b>the</b> <a href="x">link</a>',
    );
    expect(runs.find((r) => r.text === 'the')?.fontWeight).toBe(700);
    const link = runs.find((r) => r.text === 'link');
    expect(link?.decoration).toBe('underline');
  });

  it('draws an attribute color, br and li', () => {
    const { runs } = drawn(
      component('decorated-text'),
      '<font color="#C62828">red</font><br/><li>one</li>',
    );
    expect(runs.find((r) => r.text === 'red')?.color).toBe('#C62828');
    const all = runs.map((r) => String(r.text ?? '')).join('');
    expect(all).toContain('\n');
    expect(all).toContain('• one');
  });

  it('draws an inline icon, hides a hidden tag and keeps the content of an unknown one', () => {
    const c = component('decorated-text');
    expect(drawn(c, 'a <img name="star"/> b').runs.some((r) => 'icon' in r)).toBe(true);
    const hidden = drawn(c, 'a<script>secret</script>b').runs;
    expect(hidden.map((r) => String(r.text ?? '')).join('')).not.toContain('secret');
    const unknown = drawn(c, '<blink>oi</blink>').runs;
    expect(unknown.map((r) => String(r.text ?? '')).join('')).toBe('oi');
  });

  it('survives unclosed tags and empty text, and decodes entities', () => {
    const c = component('decorated-text');
    const unclosed = drawn(c, 'x <b>bold never closed').runs;
    expect(unclosed.find((r) => r.text === 'bold never closed')?.fontWeight).toBe(700);
    expect(
      drawn(c, '')
        .runs.map((r) => String(r.text ?? ''))
        .join(''),
    ).toBe('');
    expect(
      drawn(c, 'a &amp; b')
        .runs.map((r) => String(r.text ?? ''))
        .join(''),
    ).toBe('a & b');
  });

  it('draws BBCode through the bbcode format of the package', () => {
    const files = read().map((f) =>
      f.path === 'components/decorated-text.json'
        ? { ...f, text: f.text.replace('"format": "html"', '"format": "bbcode"') }
        : f,
    );
    const { runs } = drawn(
      component('decorated-text', files),
      '[b]bold[/b] [color=#C62828]red[/color]',
    );
    expect(runs.find((r) => r.text === 'bold')?.fontWeight).toBe(700);
    expect(runs.find((r) => r.text === 'red')?.color).toBe('#C62828');
  });

  it('measures the tagged marking like its hand-runs twin', () => {
    const tagged = drawn(component('decorated-text'), 'Pay <b>now</b><br/>soon');
    const twin = drawn(component('hand-runs'), 'twin');
    expect(tagged.height).toBe(twin.height);
    expect(tagged.width).toBe(twin.width);
    const text = (runs: Run[]) => runs.map((r) => String(r.text ?? '')).join('');
    expect(text(tagged.runs)).toBe(text(twin.runs));
  });
});
