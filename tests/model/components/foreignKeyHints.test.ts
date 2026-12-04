// FD1 (#3817, decisions 4 to 7 of #3088): a key or a value from another vocabulary is still refused,
// and the message names the format's own key or value at the exact path.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import { KEY_EQUIVALENTS, keyUses } from '../../../src/model/components/keyEquivalents';
import {
  parseComponent,
  type ComponentIssue,
} from '../../../src/model/components/parseComponent';

type Raw = Record<string, unknown>;

function component(template: Raw): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 40 },
    template,
  };
}

function issuesOf(template: Raw): readonly ComponentIssue[] {
  const result = parseComponent(component(template));
  return result.ok ? [] : result.issues;
}

/** The only problem of the template, which the test expects to be exactly one. */
function only(template: Raw): ComponentIssue {
  const issues = issuesOf(template);
  expect(issues.map((i) => `${i.path}: ${i.message}`).join(' | ')).toBe(
    issues.length === 1
      ? `${issues[0]?.path}: ${issues[0]?.message}`
      : 'exactly one problem',
  );
  return issues[0] as ComponentIssue;
}

const frame = (extra: Raw): Raw => ({ type: 'frame', children: [], ...extra });
const text = (extra: Raw): Raw =>
  frame({ children: [{ type: 'text', text: 'a', ...extra }] });

describe('the hint on a foreign key', () => {
  it('justifyContent on a frame points to layout.justify', () => {
    const issue = only(frame({ justifyContent: 'center' }));
    expect(issue.path).toBe('template.justifyContent');
    expect(issue.message).toBe(
      'unknown key: justifyContent; this format uses layout.justify',
    );
    expect(issue.code).toBe('component.unknownKeyUse');
    expect(issue.params).toEqual({ key: 'justifyContent', use: 'layout.justify' });
  });

  it('the kebab-case form is also a foreign name', () => {
    expect(only(frame({ 'justify-content': 'center' })).message).toBe(
      'unknown key: justify-content; this format uses layout.justify',
    );
  });

  it('fontSize on a text node points to font.size', () => {
    const issue = only(text({ fontSize: 12 }));
    expect(issue.path).toBe('template.children[0].fontSize');
    expect(issue.message).toBe('unknown key: fontSize; this format uses font.size');
  });

  it('lineHeight on a text node (a name the two vocabularies share) points to font.lineHeight', () => {
    expect(only(text({ lineHeight: 1.4 })).message).toBe(
      'unknown key: lineHeight; this format uses font.lineHeight',
    );
  });

  it('rowGap in a wrapping row names both rows, from the layout object', () => {
    const issue = only(
      frame({ layout: { type: 'row', wrap: 'wrap', rowGap: 8 }, children: [] }),
    );
    expect(issue.path).toBe('template.layout.rowGap');
    expect(issue.message).toBe('unknown key: rowGap; this format uses gap or lineGap');
    expect(issue.code).toBe('component.unknownKeyUseEither');
    expect(issue.params).toEqual({ key: 'rowGap', use: 'gap', other: 'lineGap' });
  });

  it('rowGap on the frame itself is relative to the frame', () => {
    expect(only(frame({ rowGap: 8 })).message).toBe(
      'unknown key: rowGap; this format uses layout.gap or layout.lineGap',
    );
  });

  it('clipContent on a frame points to clip', () => {
    const issue = only(frame({ clipContent: true }));
    expect(issue.path).toBe('template.clipContent');
    expect(issue.message).toBe('unknown key: clipContent; this format uses clip');
  });

  it('a key inside font, stroke and shadow is relative to that object', () => {
    expect(only(text({ font: { fontSize: 12 } })).message).toBe(
      'unknown key: fontSize; this format uses size',
    );
    expect(
      only(frame({ stroke: { color: '#000', strokeAlign: 'inside' } })).message,
    ).toBe('unknown key: strokeAlign; this format uses align');
    expect(only(frame({ shadow: { color: '#000', spreadRadius: 2 } })).message).toBe(
      'unknown key: spreadRadius; this format uses spread',
    );
  });

  it('a key from another vocabulary at the file root points to the root key', () => {
    const result = parseComponent({
      ...(component(frame({})) as Raw),
      dimensions: { width: 1, height: 1 },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((i) => i.message)).toEqual([
      'unknown key: dimensions; this format uses size',
    ]);
  });

  it('a plain unknown key keeps its text exactly', () => {
    const issue = only(frame({ banana: 1 }));
    expect(issue.message).toBe('unknown key: banana');
    expect(issue.code).toBe('component.unknownKey');
    expect(issue.params).toEqual({ key: 'banana' });
  });

  it('a key of another vocabulary where the format has no row stays plain', () => {
    expect(only(frame({ margin: 4 })).message).toBe('unknown key: margin');
  });

  it('is still an error: the component stays invalid', () => {
    expect(parseComponent(component(frame({ justifyContent: 'center' }))).ok).toBe(false);
  });
});

describe('the hint on a foreign value', () => {
  /** Today's message for a value no vocabulary uses, at the same path. */
  function plain(make: (value: unknown) => Raw): ComponentIssue {
    return only(make('banana'));
  }

  function hinted(make: (value: unknown) => Raw, value: string): ComponentIssue {
    const base = plain(make);
    const issue = only(make(value));
    expect(issue.path).toBe(base.path);
    expect(
      issue.message.startsWith(`${base.message}; this format writes "${value}" as `),
    ).toBe(true);
    return issue;
  }

  const justify = (value: unknown): Raw =>
    frame({ layout: { type: 'row', justify: value } });
  const width = (value: unknown): Raw => frame({ width: value });

  it('flex-start in layout.justify is written start', () => {
    const issue = hinted(justify, 'flex-start');
    expect(issue.path).toBe('template.layout.justify');
    expect(issue.message.endsWith('; this format writes "flex-start" as start')).toBe(
      true,
    );
    expect(issue.code).toBe('component.expectedOneOfUse');
    expect(issue.params).toMatchObject({ value: 'flex-start', use: 'start' });
  });

  it('wrap_content in a node width is written hug', () => {
    const issue = hinted(width, 'wrap_content');
    expect(issue.path).toBe('template.width');
    expect(issue.message.endsWith('; this format writes "wrap_content" as hug')).toBe(
      true,
    );
  });

  it('horizontal in direction gives the layout.type hint', () => {
    const issue = hinted((v) => frame({ direction: v }), 'horizontal');
    expect(issue.message.endsWith('as layout.type: row')).toBe(true);
  });

  it('horizontal in layout.type is written row', () => {
    const issue = hinted((v) => frame({ layout: { type: v } }), 'horizontal');
    expect(issue.message.endsWith('as row')).toBe(true);
  });

  it('fixed in a width is written as a number', () => {
    expect(hinted(width, 'fixed').message.endsWith('as <number>')).toBe(true);
  });

  it('layout.align and the sizing of the file root have their own places', () => {
    expect(
      hinted((v) => frame({ layout: { type: 'column', align: v } }), 'flex-end').message,
    ).toContain('as end');
    const result = parseComponent({
      ...(component(frame({})) as Raw),
      sizing: { width: 'match_parent' },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues[0]?.path).toBe('sizing.width');
    expect(result.issues[0]?.message).toContain(
      '; this format writes "match_parent" as fill',
    );
  });

  it('an expression value is not hinted', () => {
    const issues = issuesOf(
      width({ $switch: 'size', cases: { a: 'flex-start' }, default: 'hug' }),
    );
    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) expect(issue.message).not.toContain('this format writes');
  });

  it('a value no vocabulary uses keeps today message', () => {
    expect(plain(justify).message).toMatch(/^expected one of: /);
    expect(plain(justify).message).not.toContain('this format writes');
  });
});

describe('the hint does not promise what the object refuses', () => {
  it('a none layout is not told to use a key it does not take', () => {
    const issues = issuesOf(frame({ layout: { type: 'none', spacing: 4 } }));
    const issue = issues.find((i) => i.path === 'template.layout.spacing');
    expect(issue?.message).toBe('unknown key: spacing');
  });

  it('a name with a row in the object keeps the hint in a layout that takes the key', () => {
    const issue = only(frame({ layout: { type: 'row', spacing: 4 } }));
    expect(issue.message).toBe('unknown key: spacing; this format uses gap');
  });

  it.each([
    ['clipContent on a text node', 'text', 'clipContent', 'a text refuses clip'],
    ['backdropFilter on an ellipse', 'ellipse', 'backdropFilter', 'only frame and rect'],
    ['backdropFilter on a text node', 'text', 'backdropFilter', 'only frame and rect'],
    ['paddingFromBaseline on a frame', 'frame', 'paddingFromBaseline', 'text only'],
    ['background on a repeat', 'repeat', 'background', 'a repeat has no fill'],
    [
      'borderRadius on a polyline',
      'polyline',
      'borderRadius',
      'a polyline has no corners',
    ],
    ['borderRadius on a repeat', 'repeat', 'borderRadius', 'a repeat has no corners'],
    ['strokeAlign on a component node', 'component', 'strokeAlign', 'no stroke there'],
    ['strokeAlign on a repeat', 'repeat', 'strokeAlign', 'a repeat has no stroke'],
  ])('%s is not told to use a key the node refuses (%s)', (_name, type, key) => {
    const node: Raw =
      type === 'repeat'
        ? { type, field: 'items', template: { type: 'frame', children: [] } }
        : type === 'component'
          ? { type, id: 'other' }
          : type === 'text'
            ? { type, text: 'a' }
            : type === 'frame'
              ? { type, children: [] }
              : { type };
    const issue = issuesOf(frame({ children: [{ ...node, [key]: 'x' }] })).find(
      (i) => i.path === `template.children[0].${key}`,
    );
    expect(issue?.message).toBe(`unknown key: ${key}`);
  });

  it.each([
    ['frame', { type: 'frame', children: [] }, 'clipContent', 'clip'],
    ['rect', { type: 'rect' }, 'backdropFilter', 'backdropBlur'],
    ['text', { type: 'text', text: 'a' }, 'paddingFromBaseline', 'baselinePadding'],
    ['rect', { type: 'rect' }, 'borderRadius', 'cornerRadius'],
    ['rect', { type: 'rect' }, 'strokeAlign', 'stroke.align'],
  ])('a %s still gets the hint for %s', (_type, node, key, use) => {
    const issue = issuesOf(frame({ children: [{ ...node, [key]: 'x' }] })).find(
      (i) => i.path === `template.children[0].${key}`,
    );
    expect(issue?.message).toBe(`unknown key: ${key}; this format uses ${use}`);
  });

  it('no name points to more than two keys', () => {
    for (const entry of KEY_EQUIVALENTS)
      for (const name of entry.foreign)
        for (const place of ['node', 'layout', 'font', 'stroke', 'shadow'] as const)
          expect(keyUses(place, name, 'frame').length, `${place}: ${name}`).toBeLessThan(
            3,
          );
  });
});
