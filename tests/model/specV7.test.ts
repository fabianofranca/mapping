// `formatVersion` 7: `floating` on the type (Spatial markings stage, ME3).
import { describe, expect, it } from 'vitest';
import {
  parseSpec,
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
} from '../../src/model/spec';

function spec(formatVersion: number, floating?: unknown): unknown {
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
        annotationTypes: [
          {
            id: 't',
            name: 'T',
            fields: [],
            ...(floating === undefined ? {} : { floating }),
          },
        ],
      },
    ],
  };
}

describe('formatVersion 7: floating on the type', () => {
  it('the current version is 31 and the earlier ones are still accepted', () => {
    expect(SPEC_FORMAT_VERSION).toBe(49);
    expect(SPEC_FORMAT_VERSIONS).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
      24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44,
      45, 46, 47, 48, 49,
    ]);
    for (const v of [
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
      24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40,
    ])
      expect(parseSpec(spec(v)).ok).toBe(true);
  });

  it('accepts boolean floating in 7 and returns it on the type', () => {
    const result = parseSpec(spec(7, true));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.layers[0]?.annotationTypes[0]?.floating).toBe(true);
    const off = parseSpec(spec(7, false));
    expect(off.ok && off.spec.layers[0]?.annotationTypes[0]?.floating).toBe(false);
  });

  it('floating in an earlier version is the error "only allowed with formatVersion 7", at the exact path', () => {
    for (const v of [1, 4, 6]) {
      const result = parseSpec(spec(v, true));
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          path: 'layers[0].annotationTypes[0].floating',
          message: 'only allowed with formatVersion 7',
        }),
      );
    }
  });

  it('floating that is not a boolean is rejected', () => {
    expect(parseSpec(spec(7, 'yes')).ok).toBe(false);
  });
});
