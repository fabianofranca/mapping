// Drawing tags (stage #5100, C2, decision 32): the `tags` source of `repeat` (`$tag` name, color, icon, index; an unknown
// id is skipped) and `$tags`, the count. The component format stays 4: a library below it that uses them is refused.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import {
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  drawingValues,
  findSpecType,
  parseSpecText,
  type Project,
} from '../../src/model';
import type {
  ComponentFile,
  FieldValues,
  FrameTemplate,
  TemplateNode,
} from '../../src/model/components/componentFormat';
import { evaluate } from '../../src/model/components/expressions';
import { parseComponent } from '../../src/model/components/parseComponent';
import { expandRepeats } from '../../src/model/components/repeat';
import { SPEC_FIELD_RESOURCES_FORMAT_VERSION } from '../../src/model/spec';
import { emptyProject } from './fixtures';

type Raw = Record<string, any>;

const text = (expr: unknown): Raw => ({
  type: 'text',
  text: expr,
  font: { size: 10, lineHeight: 12 },
});

function raw(template: Raw[], version = 4): Raw {
  return {
    format: 'mapping-component',
    formatVersion: version,
    id: 'chip',
    name: 'Chip',
    size: { width: 200, height: 100 },
    template: { type: 'frame', layout: { type: 'column', gap: 2 }, children: template },
  };
}

function component(template: Raw[]): ComponentFile {
  const parsed = parseComponent(raw(template));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.component;
}

function project(value: unknown): Project {
  const parsed = parseSpecText(
    JSON.stringify({
      format: 'mapping-spec',
      formatVersion: SPEC_FIELD_RESOURCES_FORMAT_VERSION,
      id: 'notes',
      name: 'Notes',
      version: 1,
      layers: [
        {
          id: 'ui',
          name: 'Interface',
          color: '#6750A4',
          annotationTypes: [
            {
              id: 'note',
              name: 'Note',
              fields: [{ key: 'topics', type: 'tagSet', set: 'topics' }],
            },
          ],
        },
      ],
    }),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: () => 'LNOTES' });
  p = createMarking(p, {
    id: 'M1',
    containerId: null,
    rect: { x: 0, y: 0, width: 100, height: 50 },
  });
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LNOTES',
    type: { specId: 'notes', typeId: 'note' },
  });
  return {
    ...p,
    tags: [
      { id: 't1', set: 'topics', name: 'Alpha', color: '#112233', icon: 'check' },
      { id: 't2', set: 'topics', name: 'Beta', color: '#445566' },
      { id: 't3', set: 'areas', name: 'Other set', color: '#778899' },
    ],
    annotations: p.annotations.map((a) =>
      a.id === 'A1' ? { ...a, values: { topics: value as never } } : a,
    ),
  };
}

function valuesOf(p: Project): FieldValues {
  const a = p.annotations.find((x) => x.id === 'A1')!;
  return drawingValues(p, a, findSpecType(p, a.type!)!.type).values;
}

function drawn(node: TemplateNode, values: FieldValues): string {
  return String(evaluate((node as { text?: unknown }).text as never, values, ''));
}

const copies = (out: ReturnType<typeof expandRepeats>): FrameTemplate[] =>
  (out.component.template.children![0] as FrameTemplate).children as FrameTemplate[];

describe('the `tags` source of repeat', () => {
  const tagRow = {
    type: 'repeat',
    tags: 'topics',
    template: {
      type: 'frame',
      layout: { type: 'row' },
      children: [
        text({ $tag: 'name' }),
        text({ $tag: 'color' }),
        text({ $tag: 'icon' }),
        text({ $tag: 'index' }),
      ],
    },
  };

  it('draws one copy per tag in value order, reading name, color, icon and index', () => {
    const out = expandRepeats(component([tagRow]), valuesOf(project(['t2', 't1'])));
    const rows = copies(out).map((copy) =>
      copy.children!.map((n) => drawn(n, out.values)),
    );
    expect(rows).toEqual([
      ['Beta', '#445566', '', '0'],
      ['Alpha', '#112233', 'check', '1'],
    ]);
  });

  it('skips an id that is not a tag of the field’s set, and draws nothing when the value is empty', () => {
    const skipped = expandRepeats(
      component([tagRow]),
      valuesOf(project(['gone', 't3', 't1'])),
    );
    expect(copies(skipped)).toHaveLength(1);
    expect(drawn(copies(skipped)[0]!.children![0]!, skipped.values)).toBe('Alpha');
    const empty = expandRepeats(component([tagRow]), valuesOf(project(undefined)));
    expect(copies(empty)).toHaveLength(0);
  });
});

describe('$tags', () => {
  it('is the number of tags the field resolves to (unknown ids are not counted)', () => {
    const c = component([text({ $concat: [{ $tags: 'topics' }, ' tags'] })]);
    const read = (p: Project) => {
      const values = valuesOf(p);
      return drawn(c.template.children![0]!, values);
    };
    expect(read(project(['t1', 't2']))).toBe('2 tags');
    expect(read(project(['t1', 'gone']))).toBe('1 tags');
    expect(read(project(undefined))).toBe('0 tags');
  });

  it('a `tagSet` field read as a plain value is the names, comma separated', () => {
    expect(valuesOf(project(['t2', 't1', 'gone'])).topics).toBe('Beta, Alpha');
    expect(valuesOf(project(undefined)).topics).toBeNull();
  });
});

describe('the component format', () => {
  it('stays 4: `tags` and `$tags` parse in a 4 and are refused below it', () => {
    const ok = parseComponent(
      raw([
        {
          type: 'repeat',
          tags: 'topics',
          template: { type: 'frame', children: [text({ $tag: 'name' })] },
        },
        text({ $concat: [{ $tags: 'topics' }, ''] }),
      ]),
    );
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    const old = parseComponent(
      raw([text({ $concat: [{ $tags: 'topics' }, ''] })], 3),
    );
    expect(old.ok).toBe(false);
  });

  it('`$tag` is only valid inside a repeat over `tags`; the source is exclusive with `field`, `count` and `columns`', () => {
    const loose = parseComponent(raw([text({ $tag: 'name' })]));
    expect(loose.ok).toBe(false);
    const both = parseComponent(
      raw([
        {
          type: 'repeat',
          tags: 'topics',
          count: 2,
          template: { type: 'frame', children: [] },
        },
      ]),
    );
    expect(both.ok).toBe(false);
    const bad = parseComponent(
      raw([
        {
          type: 'repeat',
          tags: 'topics',
          template: { type: 'frame', children: [text({ $tag: 'weight' })] },
        },
      ]),
    );
    expect(bad.ok).toBe(false);
  });
});
