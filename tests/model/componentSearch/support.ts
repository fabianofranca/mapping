import { parseSpec, type Spec } from '../../../src/model';

/** A small specialization (version 30) with one layer `main` of types that all have a component. */
export function makeSpec(
  types: Record<string, unknown>[],
  extra: Record<string, unknown> = {},
  layers?: Record<string, unknown>[],
): Spec {
  const withComponent = (list: Record<string, unknown>[]) =>
    list.map((t) => ({ component: 'c.json', fields: [], ...t }));
  const parsed = parseSpec({
    format: 'mapping-spec',
    formatVersion: 30,
    id: 'lib',
    name: 'Lib',
    version: 1,
    layers: layers ?? [
      {
        id: 'main',
        name: 'Main',
        color: '#336699',
        annotationTypes: withComponent(types),
      },
    ],
    ...extra,
  });
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}
