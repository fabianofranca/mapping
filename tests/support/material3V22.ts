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
  return {
    ...spec,
    version: 22,
    layers: layers.map((l) => ({
      ...l,
      annotationTypes: l.annotationTypes.map((t) => oldIconType(t)),
    })),
    // a v22 spec cannot carry a migration beyond 22
    migrations: (spec.migrations ?? []).filter((m) => m.to <= 22),
  } as Spec;
}
