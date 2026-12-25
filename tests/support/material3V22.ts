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
  // B2 of #5493: some of the 35 fields were renamed after version 23 (`button.icon` is `contentIcon`): the 22 -> 23
  // steps still carry the version 22 key.
  const renames = (spec.migrations ?? [])
    .filter((m) => m.from === 23 && m.to === 30)
    .flatMap((m) => m.steps)
    .flatMap((x) => (x.op === 'rename-field' ? [x] : []));
  const compose = (type: string, field: string): Record<string, string> => {
    const s = steps.find(
      (x) => x.op === 'map-values' && x.type === type && x.field === field,
    );
    return s?.op === 'map-values' ? s.values : {};
  };
  const revert = (type: string, f: SpecField, path: string): SpecField => {
    if (f.type !== 'icon') return f;
    // a field renamed after version 23 stays an `icon` here: the reconstruction keeps the current key
    if (renames.some((r) => r.type === type && r.to === f.key)) return f;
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
  // The version 22 key of a field that later versions renamed or removed: it stays beside the current one, as a
  // `string` with the Compose names, so the 22 -> 23 step has a field to map.
  const removedFields = (t: SpecAnnotationType): SpecField[] =>
    steps.flatMap((x) =>
      x.op === 'map-values' &&
      x.type === t.id &&
      !x.field.includes('.') &&
      !(t.fields ?? []).some((f) => f.key === x.field)
        ? [
            {
              key: x.field,
              label: x.field,
              type: 'string',
              suggestions: Object.keys(x.values),
            } as SpecField,
          ]
        : [],
    );
  const layers = spec.layers.map((l) => ({
    ...l,
    annotationTypes: l.annotationTypes.map((t): SpecAnnotationType => ({
      ...t,
      fields: (t.fields ?? [])
        .map((f) =>
          f.type === 'table'
            ? {
                ...f,
                columns: (f.columns ?? []).map((c) =>
                  revert(t.id, c as SpecField, `${f.key}.${c.key}`),
                ),
              }
            : revert(t.id, f, f.key),
        )
        .concat(removedFields(t)),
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
  // A5 (#5493): neither did the tab, segment and menu item types; their parents carried a table too.
  const column = (key: string): SpecField =>
    ({ key, label: key, type: 'string' }) as SpecField;
  const flag = (key: string): SpecField =>
    ({ key, label: key, type: 'enum', options: ['true', 'false'] }) as SpecField;
  const icon = (type: string, table: string, key: string): SpecField =>
    revert(type, { key, label: key, type: 'icon' } as SpecField, `${table}.${key}`);
  const table = (key: string, columns: SpecField[]): SpecField =>
    ({ key, label: key, type: 'table', columns }) as SpecField;
  const rows = (type: string, key: string): SpecField =>
    table(key, [column('label'), icon(type, key, 'icon'), flag('selected')]);
  const A5_TABLES: Record<string, SpecField> = {
    tabs: rows('tabs', 'items'),
    'segmented-button': rows('segmented-button', 'options'),
    'dropdown-menu': table('items', [
      column('text'),
      icon('dropdown-menu', 'items', 'leadingIcon'),
      icon('dropdown-menu', 'items', 'trailingIcon'),
      flag('enabled'),
      flag('selected'),
    ]),
  };
  const PARENTS = [
    'navigation-bar',
    'short-navigation-bar',
    'navigation-rail',
    'navigation-drawer',
  ];
  const isItem = (id: string): boolean =>
    /navigation-(bar|rail|drawer)-item$/.test(id) ||
    ['tab', 'leading-icon-tab', 'segmented-button-item', 'dropdown-menu-item'].includes(
      id,
    );
  const withItems = (t: SpecAnnotationType): SpecAnnotationType => {
    const out: SpecAnnotationType = { ...t };
    if (t.usage?.related !== undefined)
      out.usage = { ...t.usage, related: t.usage.related.filter((id) => !isItem(id)) };
    const own = A5_TABLES[t.id];
    if (own === undefined && !PARENTS.includes(t.id)) return out;
    out.fields = [own ?? itemsTable(t.id), ...(t.fields ?? [])];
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
        // MI7 of #5513: nor did the scrim.
        .filter(
          (t) =>
            !t.id.endsWith('-navigation-bar-item') && !isItem(t.id) && t.id !== 'scrim',
        )
        .map((t) => oldIconType(withItems(t))),
    })),
    // a v22 spec cannot carry a migration beyond 22
    // B3 of #5493: an older step that fills a field renamed since (`slider.valueEnd`) points at the current key,
    // which is the one this reconstruction keeps.
    migrations: (spec.migrations ?? [])
      .filter((m) => m.to <= 22)
      .map((m) => ({
        ...m,
        steps: m.steps.map((x) => {
          if (x.op !== 'fill-field') return x;
          const rename = renames.find((r) => r.type === x.type && r.from === x.field);
          return rename === undefined ? x : { ...x, field: rename.to };
        }),
      })),
  } as Spec;
}
