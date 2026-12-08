// Fixes of the closing review of #4119 (`/code-review high` of the whole epic): a style's nested rows get new ids and a
// style's `[]` is accepted only in a table column.
import { describe, expect, it } from 'vitest';
import { findSpecType, styleState, type JsonValue } from '../../src/model';
import { cloneStyleValue } from '../../src/model/styleResolve';
import { addStyle, chipProject, TYPE } from './styleFixtures';

describe('cloneStyleValue', () => {
  it('gives new ids to the rows of a nested table at every level', () => {
    let n = 0;
    const value: JsonValue = [
      {
        _id: 'r1',
        name: 'a',
        options: [{ _id: 'o1', state: 'x', deep: [{ _id: 'd1' }] }, { _id: 'o2' }],
      },
    ];
    const copy = cloneStyleValue(value, () => `n${++n}`);
    const ids: string[] = [];
    const collect = (v: JsonValue): void => {
      if (!Array.isArray(v)) return;
      for (const row of v) {
        if (typeof row !== 'object' || row === null || Array.isArray(row)) continue;
        const record = row as { readonly [key: string]: JsonValue };
        ids.push(String(record._id));
        for (const cell of Object.values(record)) collect(cell);
      }
    };
    collect(copy);
    expect(ids).toHaveLength(4);
    expect(ids.every((id) => /^n\d+$/.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(4);
    // The cells that are not ids stay as they were.
    expect(JSON.stringify(copy)).toContain('"state":"x"');
  });

  it('leaves a value that is not rows as it is', () => {
    expect(cloneStyleValue('text', () => 'n')).toBe('text');
  });
});

describe('styleState with an empty list in a simple column', () => {
  it('an empty list in a string column of a style row is invalid; in a table it stays valid', () => {
    const p = addStyle(chipProject(), 'S1', {});
    const found = findSpecType(p, TYPE);
    expect(found).not.toBeNull();
    const base = p.styles![0]!;
    const bad = { ...base, values: { rows: [{ _id: 'r1', text: [] }] } };
    expect(styleState(p, bad).invalidValues).toEqual(['rows']);
    const ok = { ...base, values: { rows: [{ _id: 'r1', text: 'a' }] } };
    expect(styleState(p, ok).invalidValues).toEqual([]);
  });
});
