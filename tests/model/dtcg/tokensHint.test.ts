// FD2 (#3818, decision 19 of #3088): DTCG pasted into `tokens` gets a hint that names `plan_tokens_import`;
// a plain unknown key keeps today's text.
import { describe, expect, it } from 'vitest';
import { parseSpec, type SpecIssue } from '../../../src/model/spec';

const HINT = 'this looks like a DTCG document: convert it with plan_tokens_import';

function spec(formatVersion: number, tokens: unknown): Record<string, unknown> {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 's',
    name: 'S',
    version: 1,
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [{ id: 't', name: 'T', fields: [] }],
      },
    ],
    tokens,
  };
}

function issues(formatVersion: number, tokens: unknown): SpecIssue[] {
  const parsed = parseSpec(spec(formatVersion, tokens));
  if (parsed.ok) throw new Error('the specialization should be invalid');
  return parsed.issues;
}

const DTCG = { color: { brand: { $type: 'color', $value: '#3366cc' } } };

describe('the hint for DTCG in tokens', () => {
  it.each([15, 23])(
    'names the tool on a DTCG group in tokens (formatVersion %i)',
    (version) => {
      const found = issues(version, { modes: ['a'], values: {}, ...DTCG }).filter(
        (issue) => issue.path === 'tokens.color',
      );
      expect(found).toHaveLength(1);
      expect(found[0]?.message).toBe(`unknown key: color; ${HINT}`);
      expect(found[0]?.code).toBe('spec.tokenKeyDtcg');
      expect(found[0]?.params).toEqual({ key: 'color' });
    },
  );

  it('names the tool when the unknown key itself is a DTCG token', () => {
    const found = issues(23, { values: {}, brand: { $value: '#fff' } });
    expect(found.map((issue) => issue.message)).toContain(`unknown key: brand; ${HINT}`);
  });

  it('finds the DTCG at any depth', () => {
    const found = issues(23, { values: {}, a: { b: { c: { d: { $type: 'color' } } } } });
    expect(found.map((issue) => issue.code)).toContain('spec.tokenKeyDtcg');
  });

  it('names the tool on a $type inside a $value wrapper', () => {
    const found = issues(23, {
      values: { brand: { $type: 'color', $value: '#3366cc' } },
    });
    const hit = found.find((issue) => issue.path === 'tokens.values.brand.$type');
    expect(hit?.message).toBe(`unknown key: $type; ${HINT}`);
    expect(hit?.code).toBe('spec.tokenKeyDtcg');
  });

  it('keeps the plain text for an unknown key that holds no DTCG', () => {
    for (const version of [15, 23]) {
      const found = issues(version, {
        modes: ['a'],
        values: {},
        zz: 1,
        other: { x: [1, 2] },
      });
      const texts = found.map((issue) => issue.message);
      expect(texts).toContain('unknown key: zz');
      expect(texts).toContain('unknown key: other');
      expect(found.map((issue) => issue.code)).not.toContain('spec.tokenKeyDtcg');
    }
  });

  it('keeps the plain text for another unknown key of a wrapper', () => {
    const found = issues(23, { values: { brand: { $value: '#fff', $type2: 'x' } } });
    expect(found.map((issue) => issue.message)).toContain('unknown key: $type2');
  });
});
