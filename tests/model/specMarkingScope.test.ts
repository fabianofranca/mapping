// The `marking` scope of a file format (stage #4555, MX1, decisions 1 and 4): `fileFormats[].scope`
// takes a third value, `"marking"`, from the `formatVersion` in `MARKING_SCOPE_VERSION`. Below it
// the value is refused at its path, another value gives the three-value message, the file keeps
// the value through `parseSpec` and `serializeSpec`, and `diffSpecs` ignores it (`fileFormats`
// is outside the version contract).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  MARKING_SCOPE_VERSION,
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  diffSpecs,
  parseSpec,
  serializeSpec,
  type Spec,
} from '../../src/model';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ONLY = `only allowed with formatVersion ${MARKING_SCOPE_VERSION}`;

/** A specialization with one type and two formats over one plugin: a container one and a marking one. */
function markingSpec(edit?: (spec: Json) => void, formatVersion = MARKING_SCOPE_VERSION) {
  const spec: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'tree',
    name: 'Tree',
    version: 1,
    fileFormats: [
      {
        id: 'tree-screen',
        name: 'Tree of a screen',
        extension: 'json',
        plugin: 'plugins/tree.js',
        contract: 1,
        scope: 'container',
      },
      {
        id: 'tree-node',
        name: 'Tree of a node',
        extension: 'json',
        plugin: 'plugins/tree.js',
        contract: 1,
        scope: 'marking',
      },
    ],
    layers: [
      {
        id: 'ui',
        name: 'UI',
        color: '#112233',
        annotationTypes: [
          { id: 'item', name: 'Item', fields: [{ key: 'label', type: 'string' }] },
        ],
      },
    ],
  };
  edit?.(spec);
  return spec;
}

const issuesOf = (raw: Json) => {
  const r = parseSpec(raw);
  return r.ok ? [] : r.issues.map(({ path, message }) => ({ path, message }));
};

describe('the `marking` scope of a file format', () => {
  it('the version is accepted and not newer than the current one', () => {
    expect(MARKING_SCOPE_VERSION).toBeLessThanOrEqual(SPEC_FORMAT_VERSION);
    expect(SPEC_FORMAT_VERSIONS).toContain(MARKING_SCOPE_VERSION);
  });

  it('scope "marking" is valid at the new version', () => {
    expect(issuesOf(markingSpec())).toEqual([]);
    const result = parseSpec(markingSpec());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.fileFormats?.[1]?.scope).toBe('marking');
  });

  it('one version below, the value is refused at fileFormats[i].scope', () => {
    const issues = issuesOf(markingSpec(undefined, MARKING_SCOPE_VERSION - 1));
    expect(issues).toEqual([{ path: 'fileFormats[1].scope', message: ONLY }]);
  });

  it('a version below the format list is still told at fileFormats, not at the scope', () => {
    const issues = issuesOf(markingSpec(undefined, 19));
    expect(issues).toEqual([
      { path: 'fileFormats', message: 'only allowed with formatVersion 20' },
    ]);
  });

  it('the other scopes stay valid below the new version', () => {
    const edit = (s: Json) => (s.fileFormats[1].scope = 'project');
    expect(issuesOf(markingSpec(edit, MARKING_SCOPE_VERSION - 1))).toEqual([]);
  });

  it('another value lists the three scopes', () => {
    const issues = issuesOf(markingSpec((s) => (s.fileFormats[1].scope = 'page')));
    expect(issues).toEqual([
      {
        path: 'fileFormats[1].scope',
        message: 'invalid scope; use "project", "container" or "marking"',
      },
    ]);
  });

  it('an invalid value is told as invalid, whatever the version', () => {
    const issues = issuesOf(
      markingSpec((s) => {
        s.fileFormats[0].scope = 'page';
        s.fileFormats[1].scope = 'container';
      }, MARKING_SCOPE_VERSION - 1),
    );
    expect(issues).toEqual([
      {
        path: 'fileFormats[0].scope',
        message: 'invalid scope; use "project", "container" or "marking"',
      },
    ]);
  });

  it('parseSpec then serializeSpec keeps the value', () => {
    const result = parseSpec(markingSpec());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const written = JSON.parse(serializeSpec(result.spec)) as Json;
    expect(written.fileFormats.map((f: Json) => f.scope)).toEqual([
      'container',
      'marking',
    ]);
    const again = parseSpec(written);
    expect(again.ok).toBe(true);
  });

  it('the published JSON Schema accepts the value', () => {
    const schema = JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as Record<
      string,
      unknown
    >;
    const validator = z.fromJSONSchema(schema as never);
    expect(validator.safeParse(markingSpec()).success).toBe(true);
    expect(
      validator.safeParse(markingSpec((s) => (s.fileFormats[1].scope = 'page'))).success,
    ).toBe(false);
  });

  it('diffSpecs reports nothing between two files that differ only in a format scope', () => {
    const parse = (raw: Json): Spec => {
      const r = parseSpec(raw);
      if (!r.ok) throw new Error(r.errors.join('\n'));
      return r.spec;
    };
    const before = parse(markingSpec((s) => (s.fileFormats[1].scope = 'container')));
    const after = parse(markingSpec());
    expect(diffSpecs(before, after)).toEqual([]);
  });
});
