import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../../src/model/catalog';
import { catalogDesign } from '../../src/model/catalogDesign';
import { DESIGN_TOPICS } from '../../src/model/design/topics';
import { rulesOfTopic } from '../../src/model/design/rules';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function spec(extra: Json = {}): Json {
  return {
    format: 'mapping-spec',
    formatVersion: 29,
    id: 'ui',
    name: 'UI',
    version: 1,
    layers: [
      {
        id: 'controls',
        name: 'Controls',
        color: '#336699',
        annotationTypes: [{ id: 'button', name: 'Button', fields: [] }],
      },
    ],
    ...extra,
  };
}

function catalogOf(json: Json) {
  return buildCatalog([{ path: 'ui.json', text: JSON.stringify(json) }], {
    proofs: false,
  });
}

const TYPE_TOKENS = {
  values: { 'type-body': { $value: { size: 14, weight: 400 }, $group: 'type' } },
};

const DESIGN = {
  spacing: { scale: [4, 8, 16], screenMargin: 24 },
  typography: { roles: { $tokens: 'type' } },
  actions: { primary: [{ type: 'button' }] },
  rules: [
    { id: 'lib.cards-gap', topic: 'spacing', text: 'Cards are 8 apart.', why: 'Rhythm.' },
    {
      overrides: 'alignment.center-short-only',
      off: true,
      reason: 'Empty states center.',
    },
    {
      overrides: 'typography.max-sizes',
      params: { max: 5 },
      reason: 'The overview adds a display size.',
    },
    {
      overrides: 'spacing.vertical-rhythm',
      check: false,
      reason: 'Not measurable here.',
    },
  ],
};

describe('catalogDesign', () => {
  it('gives null when the specialization did not load', () => {
    expect(catalogDesign(buildCatalog([]))).toBeNull();
  });

  it('a library with a design section: the four values with their source and its own rules', () => {
    const out = catalogDesign(catalogOf(spec({ design: DESIGN, tokens: TYPE_TOKENS })))!;
    expect(out.values.spacing.scale.source).toBe('declared');
    expect(out.values.spacing.scale.steps.map((s) => s.value)).toEqual([4, 8, 16]);
    expect(out.values.spacing.screenMargin.source).toBe('declared');
    expect(out.values.spacing.screenMargin.value?.value).toBe(24);
    expect(out.values.typography.source).toBe('declared');
    expect(out.values.typography.roles.map((r) => r.size)).toEqual([14]);
    expect(out.values.actions.source).toBe('declared');
    expect(out.values.actions.primary.map((a) => a.type)).toEqual(['button']);
    expect(out.own).toEqual([
      {
        id: 'lib.cards-gap',
        topic: 'spacing',
        text: 'Cards are 8 apart.',
        severity: 'should',
        why: 'Rhythm.',
      },
    ]);
  });

  it('a changed, an off and a not-audited generic rule keep their reasons', () => {
    const out = catalogDesign(catalogOf(spec({ design: DESIGN, tokens: TYPE_TOKENS })))!;
    const find = (id: string) =>
      out.topics.flatMap((t) => t.rules).find((r) => r.rule.id === id)!;
    const changed = find('typography.max-sizes');
    expect(changed.state).toBe('changed');
    expect(changed.params).toEqual([{ name: 'max', default: 4, value: 5 }]);
    expect(changed.change?.reason).toBe('The overview adds a display size.');
    const off = find('alignment.center-short-only');
    expect(off.state).toBe('off');
    expect(off.change?.reason).toBe('Empty states center.');
    const unchecked = find('spacing.vertical-rhythm');
    expect(unchecked.state).toBe('not-audited');
    expect(unchecked.change?.reason).toBe('Not measurable here.');
    const untouched = find('spacing.scale');
    expect(untouched.state).toBe('default');
    expect(untouched.change).toBeUndefined();
    expect(untouched.params).toEqual([]);
  });

  it('lists the rules of each topic in index order', () => {
    const out = catalogDesign(catalogOf(spec({ design: DESIGN, tokens: TYPE_TOKENS })))!;
    expect(out.topics.map((t) => t.id)).toEqual(DESIGN_TOPICS.map((t) => t.id));
    for (const topic of out.topics) {
      expect(topic.rules.map((r) => r.rule.id)).toEqual(
        rulesOfTopic(topic.id).map((r) => r.id),
      );
    }
  });

  it('a library with tokens only: the values are inferred, with no own rule or change', () => {
    const out = catalogDesign(
      catalogOf(
        spec({
          tokens: {
            values: {
              'space-4': { $value: 4, $group: 'space' },
              'space-8': { $value: 8, $group: 'space' },
            },
          },
        }),
      ),
    )!;
    expect(out.values.spacing.scale.source).toBe('tokens');
    expect(out.values.spacing.scale.steps.map((s) => s.value)).toEqual([4, 8]);
    expect(out.own).toEqual([]);
    expect(out.topics.flatMap((t) => t.rules).every((r) => r.state === 'default')).toBe(
      true,
    );
  });

  it('a library with nothing: the four values come from the default or are unknown', () => {
    const out = catalogDesign(catalogOf(spec()))!;
    expect(out.values.spacing.scale.source).toBe('default');
    expect(out.values.spacing.screenMargin.source).toBe('default');
    expect(['default', 'unknown']).toContain(out.values.typography.source);
    expect(['types', 'unknown']).toContain(out.values.actions.source);
    expect(out.own).toEqual([]);
  });

  it('lists under each topic the documents that speak about it', () => {
    const out = catalogDesign(
      catalogOf(
        spec({
          documents: [
            { id: 'a', name: 'A', doc: 'a.md', topics: ['spacing', 'layout'] },
            { id: 'b', name: 'B', doc: 'b.md', topics: ['layout'] },
            { id: 'c', name: 'C', doc: 'c.md' },
          ],
        }),
      ),
    )!;
    const docs = (id: string) =>
      out.topics.find((t) => t.id === id)!.documents.map((d) => d.id);
    expect(docs('spacing')).toEqual(['a']);
    expect(docs('layout')).toEqual(['a', 'b']);
    expect(docs('content')).toEqual([]);
  });
});
