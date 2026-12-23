import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getComponent, listComponents } from '../../mcp/componentTools';
import { Roots } from '../../mcp/paths';

// Stage #4002, B3 (decision 18): `list_components` with `fields: true` is the field sheet of a
// whole library: per type with a component, its `fields` and `slots`, with `optionSets` once at
// the top, by the `get_component` rule.

type Json = Record<string, unknown>;
interface FieldView {
  key: string;
  type: string;
  required: boolean;
  options?: string[];
  optionSet?: string;
  optionCount?: number;
  columns?: FieldView[];
  fields?: FieldView[];
}
interface Entry extends Json {
  type: string;
  fields?: (FieldView | string)[];
  slots?: { accepts: string[]; max: number | null }[];
}

const roots = new Roots([resolve('.')]);
const sheet = (fields?: boolean) =>
  listComponents(roots, {
    reference: 'material3-compose',
    ...(fields === undefined ? {} : { fields }),
  });

/**
 * The one-line form of a field: `key:type`, then `(a|b)` or `@optionSet` for an enum, `!` when
 * required and `=default`. The other fields are objects.
 */
function norm(field: FieldView | string): FieldView {
  if (typeof field !== 'string') return { ...field, required: field.required === true };
  const m = /^([^:]+):(\w+)(?:\((.*?)\)|@([^!=]+))?(!)?(?:=(.*))?$/.exec(field)!;
  return {
    key: m[1]!,
    type: m[2]!,
    required: m[5] === '!',
    ...(m[3] === undefined ? {} : { options: m[3].split('|') }),
    ...(m[4] === undefined ? {} : { optionSet: m[4] }),
  };
}

function walk(fields: (FieldView | string)[], visit: (f: FieldView) => void): void {
  for (const raw of fields) {
    const f = norm(raw);
    visit(f);
    walk(f.columns ?? [], visit);
    walk(f.fields ?? [], visit);
  }
}

describe('list_components with fields: true', () => {
  it('leaves the list unchanged by default', async () => {
    const plain = await sheet();
    expect(plain).not.toHaveProperty('optionSets');
    for (const c of plain.components as Entry[]) expect(c).not.toHaveProperty('fields');
    expect(await sheet(false)).toEqual(plain);
  });

  it('gives each type with a component its fields, as get_component does', async () => {
    const out = await sheet(true);
    const components = out.components as Entry[];
    expect(components.length).toBeGreaterThan(10);
    const sets = (out.optionSets ?? {}) as Record<string, string[]>;
    for (const c of components) {
      const full = await getComponent(roots, {
        reference: 'material3-compose',
        type: c.type,
      });
      expect(c.fields, c.type).toBeDefined();
      expect(c.fields!.map((f) => norm(f).key)).toEqual(
        (full.fields as FieldView[]).map((f) => f.key),
      );
      expect(c.fields!.map((f) => [norm(f).type, norm(f).required])).toEqual(
        (full.fields as FieldView[]).map((f) => [f.type, f.required]),
      );
      // Options match, through the sheet's shared sets or the full answer's.
      const fullSets = (full.optionSets ?? {}) as Record<string, string[]>;
      const listOf = (f: FieldView, from: Record<string, string[]>) =>
        f.optionSet === undefined ? f.options : from[f.optionSet];
      expect(c.fields!.map((f) => listOf(norm(f), sets))).toEqual(
        (full.fields as FieldView[]).map((f) => listOf(f, fullSets)),
      );
      expect(c.slots ?? null).toEqual((full.slots as Json[] | undefined) ?? null);
      walk(c.fields!, (f) => {
        if (f.optionSet !== undefined) {
          expect(sets[f.optionSet], `${c.type}.${f.key}`).toBeInstanceOf(Array);
          expect(f.options).toBeUndefined();
        }
      });
    }
  });

  it('keeps optionSets once at the top, never per type', async () => {
    const out = await sheet(true);
    for (const c of out.components as Entry[]) expect(c).not.toHaveProperty('optionSets');
  });

  // A5 (#5493): four more item types (tab, leading icon tab, segment, menu item) in the sheet.
  // C3 (#5570): the owner raised the budget from 45,000 (decision 27 color fields; C4 to come).
  it('keeps the sheet of the material3-compose library within 55,000 bytes', async () => {
    const out = await sheet(true);
    expect(Buffer.byteLength(JSON.stringify(out))).toBeLessThanOrEqual(55_000);
  });
});
