import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  parseSpecText,
  type Spec,
  type SpecAnnotationType,
  type SpecField,
} from '../../src/model';

// The Material 3 (Compose) library at version 23 and its reconstruction as version 22 (the 35 icon fields back to
// `string` with the Compose names), shared by the tests that update a v22 project.

export const LIB = join(__dirname, '../../libraries/material3-compose');
export const spec23 = (() => {
  const parsed = parseSpecText(
    readFileSync(join(LIB, 'material3-compose.spec.json'), 'utf8'),
  );
  if (!parsed.ok)
    throw new Error('unreadable library: ' + JSON.stringify(parsed).slice(0, 600));
  return parsed.spec;
})();

export const migration = spec23.migrations?.find((m) => m.from === 22 && m.to === 23);

/** Version 22 had no `imageVector` code and labeled the icon types by their icon field. */
function oldIconType(t: SpecAnnotationType): SpecAnnotationType {
  const labels: Record<string, string> = {
    icon: 'imageVector',
    'icon-button': 'icon',
    'icon-toggle-button': 'icon',
  };
  const out: SpecAnnotationType = { ...t };
  if (labels[t.id] !== undefined) out.labelField = labels[t.id]!;
  const compose = t.code?.['compose'] as unknown as Record<string, unknown> | undefined;
  if (t.id === 'icon' && compose !== undefined) {
    const params = { ...(compose['params'] as Record<string, unknown> | undefined) };
    const values = { ...(compose['values'] as Record<string, unknown> | undefined) };
    delete params['imageVector'];
    delete values['imageVector'];
    out.code = {
      ...t.code,
      compose: { ...compose, params, values },
    } as unknown as SpecAnnotationType['code'];
  }
  return out;
}

/** The package as it was at version 22: the 35 fields are `string` with the Compose names as suggestions. */
export function asVersion22(spec: Spec): Spec {
  const steps = migration?.steps ?? [];
  const compose = (type: string, field: string): Record<string, string> => {
    const s = steps.find(
      (x) => x.op === 'map-values' && x.type === type && x.field === field,
    );
    return s?.op === 'map-values' ? s.values : {};
  };
  const revert = (type: string, f: SpecField, path: string): SpecField => {
    if (f.type !== 'icon') return f;
    const values = compose(type, path);
    const back = Object.fromEntries(Object.entries(values).map(([k, v]) => [v, k]));
    const { default: def, ...rest } = f as SpecField & { default?: string };
    return {
      ...rest,
      type: 'string',
      suggestions: Object.keys(values),
      ...(def === undefined ? {} : { default: back[def] ?? def }),
    } as SpecField;
  };
  const layers = spec.layers.map((l) => ({
    ...l,
    annotationTypes: l.annotationTypes.map((t): SpecAnnotationType => ({
      ...t,
      fields: (t.fields ?? []).map((f) =>
        f.type === 'table'
          ? {
              ...f,
              columns: (f.columns ?? []).map((c) =>
                revert(t.id, c as SpecField, `${f.key}.${c.key}`),
              ),
            }
          : revert(t.id, f, f.key),
      ),
    })),
  }));
  // A4 (#5493): version 22 had no item types; the four parents carried an `items` table instead of children.
  const itemsTable = (type: string): SpecField =>
    ({
      key: 'items',
      type: 'table',
      columns: [
        { key: 'label', type: 'string' },
        revert(type, { key: 'icon', type: 'icon' } as SpecField, 'items.icon'),
        { key: 'selected', type: 'enum', options: ['true', 'false'] },
      ],
    }) as SpecField;
  const PARENTS = [
    'navigation-bar',
    'short-navigation-bar',
    'navigation-rail',
    'navigation-drawer',
  ];
  const isItem = (id: string): boolean => /navigation-(bar|rail|drawer)-item$/.test(id);
  const withItems = (t: SpecAnnotationType): SpecAnnotationType => {
    const out: SpecAnnotationType = { ...t };
    if (t.usage?.related !== undefined)
      out.usage = { ...t.usage, related: t.usage.related.filter((id) => !isItem(id)) };
    if (!PARENTS.includes(t.id)) return out;
    out.fields = [itemsTable(t.id), ...(t.fields ?? [])];
    // the item types did not exist: the content slot (if any) accepted anything
    if (t.slots !== undefined)
      out.slots = t.slots.map((slot) => ({ ...slot, accepts: undefined }));
    return out;
  };
  return {
    ...spec,
    version: 22,
    layers: layers.map((l) => ({
      ...l,
      annotationTypes: l.annotationTypes
        .filter(
          (t) =>
            !t.id.endsWith('-navigation-bar-item') &&
            !/navigation-(bar|rail|drawer)-item$/.test(t.id),
        )
        .map((t) => oldIconType(withItems(t))),
    })),
    // a v22 spec cannot carry a migration beyond 22
    migrations: (spec.migrations ?? []).filter((m) => m.to <= 22),
  } as Spec;
}
