// The renames of the Material 3 Compose library fields since the frozen v1 fixtures (tests/fixtures/material3-*-v1.json):
// the `weight` field left the type roots (the weight lives on the marking), `fill` became `fillMaxWidth` /
// `fillMaxHeight`, and the layout keys follow the Compose parameter names. Every label equals its key.
type Raw = Record<string, unknown>;

/** Field key renames per component id, from the v1 key to the key the library has now. */
export const V1_FIELD_RENAMES: Record<string, Record<string, string>> = {
  row: { spacing: 'horizontalArrangementSpacedBy', scroll: 'horizontalScroll' },
  column: { spacing: 'verticalArrangementSpacedBy', scroll: 'verticalScroll' },
  'lazy-column': { spacing: 'verticalArrangementSpacedBy' },
  'lazy-row': { spacing: 'horizontalArrangementSpacedBy' },
  'lazy-vertical-grid': {
    minColumnWidth: 'minSize',
    verticalSpacing: 'verticalArrangementSpacedBy',
    horizontalSpacing: 'horizontalArrangementSpacedBy',
  },
  'flow-row': {
    spacing: 'horizontalArrangementSpacedBy',
    verticalSpacing: 'verticalArrangementSpacedBy',
  },
};

const FILL_OPTION: Record<string, string> = {
  width: 'fillMaxWidth',
  height: 'fillMaxHeight',
};

const renameValue = (key: string, value: unknown): unknown =>
  value === 'fill' && key in FILL_OPTION ? FILL_OPTION[key] : value;

/** A v1 field as the library declares it now (no `weight`: see `isV1Weight`). */
export function renameV1Field(id: string, field: Raw): Raw {
  const key = field.key as string | undefined;
  if (key === undefined) return field;
  const renamed = V1_FIELD_RENAMES[id]?.[key];
  const out: Raw = { ...field };
  if (renamed !== undefined) {
    out.key = renamed;
    out.label = renamed;
  }
  if (Array.isArray(field.options) && key in FILL_OPTION)
    out.options = field.options.map((o) => renameValue(key, o));
  if ('default' in field) out.default = renameValue(key, field.default);
  return out;
}

export const isV1Weight = (field: Raw): boolean => field.key === 'weight';

/** The values of a v1 example with the renamed keys and options; `weight` is dropped. */
export function renameV1Values(id: string, values: Raw | undefined): Raw {
  const out: Raw = {};
  for (const [k, v] of Object.entries(values ?? {})) {
    if (k === 'weight') continue;
    out[V1_FIELD_RENAMES[id]?.[k] ?? k] = renameValue(k, v);
  }
  return out;
}

/** The 22 types with the Width/Height option: `fillMaxWidth`/`fillMaxHeight` need component formatVersion 5. */
export const FORMAT_5_TYPES: ReadonlySet<string> = new Set([
  'scaffold',
  'surface',
  'box',
  'row',
  'column',
  'lazy-column',
  'lazy-row',
  'lazy-vertical-grid',
  'flow-row',
  'spacer',
  'horizontal-pager',
  'text',
  'image',
  'button',
  'text-field',
  'card',
  'slider',
  'search-bar',
  'secure-text-field',
  'carousel',
  'pull-to-refresh',
  'swipe-to-dismiss',
]);
