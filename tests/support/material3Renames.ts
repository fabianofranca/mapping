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
  // B2 (#5564): the Compose names (the `style`/`size`/`selection`/`orientation` selectors became `composable`).
  button: {
    label: 'contentText',
    icon: 'contentIcon',
    style: 'composable',
    color: 'borderColor',
    horizontal: 'contentPaddingHorizontal',
    vertical: 'contentPaddingVertical',
  },
  fab: { icon: 'content', size: 'composable' },
  chip: {
    style: 'composable',
    leadingIconDescription: 'leadingIconContentDescription',
    trailingIconDescription: 'trailingIconContentDescription',
    width: 'borderWidth',
    color: 'borderColor',
  },
  card: { style: 'composable', color: 'borderColor' },
  'list-item': {
    leadingIcon: 'leadingContentIcon',
    leadingImage: 'leadingContentImage',
    trailingContent: 'trailingContentText',
    trailingIcon: 'trailingContentIcon',
  },
  'bottom-sheet': { style: 'composable' },
  'icon-button': {
    icon: 'content',
    style: 'composable',
    width: 'borderWidth',
    color: 'borderColor',
  },
  'icon-toggle-button': {
    icon: 'content',
    style: 'composable',
    width: 'borderWidth',
    color: 'borderColor',
  },
  'date-picker': { selection: 'composable' },
  divider: {
    orientation: 'composable',
    inset: 'paddingHorizontal',
    insetStart: 'paddingStart',
    insetEnd: 'paddingEnd',
  },
  badge: { count: 'content' },
  'bottom-app-bar': {
    floatingActionButtonDescription: 'floatingActionButtonContentDescription',
    horizontal: 'contentPaddingHorizontal',
    vertical: 'contentPaddingVertical',
  },
  carousel: {
    style: 'composable',
    horizontal: 'contentPaddingHorizontal',
    vertical: 'contentPaddingVertical',
  },
  'dropdown-menu': { style: 'composable', width: 'borderWidth', color: 'borderColor' },
  'alert-dialog': { style: 'composable', contentDescription: 'iconContentDescription' },
  // B3 (#5565): the Compose names of the components from `navigation-bar` to `top-app-bar`.
  'navigation-drawer': { style: 'composable' },
  'navigation-rail': { style: 'composable' },
  'progress-indicator': { shape: 'composable' },
  'search-bar': {
    style: 'composable',
    leadingIconDescription: 'leadingIconContentDescription',
    trailingIconDescription: 'trailingIconContentDescription',
  },
  'secure-text-field': {
    style: 'composable',
    leadingIconDescription: 'leadingIconContentDescription',
    trailingIconDescription: 'trailingIconContentDescription',
    horizontal: 'contentPaddingHorizontal',
    vertical: 'contentPaddingVertical',
  },
  'segmented-button': { selection: 'composable' },
  slider: { type: 'composable', valueEnd: 'valueEndInclusive' },
  'swipe-to-dismiss': {
    title: 'headlineContent',
    supportingText: 'supportingContent',
    icon: 'backgroundContent',
    iconDescription: 'backgroundContentContentDescription',
    direction: 'initialValue',
  },
  switch: {
    thumbIcon: 'thumbContent',
    thumbIconDescription: 'thumbContentContentDescription',
  },
  tabs: { style: 'composable' },
  'text-field': {
    style: 'composable',
    leadingIconDescription: 'leadingIconContentDescription',
    trailingIconDescription: 'trailingIconContentDescription',
  },
  'time-picker': { mode: 'composable', hour: 'initialHour', minute: 'initialMinute' },
  tooltip: { style: 'composable' },
  'top-app-bar': {
    style: 'composable',
    navigationIconDescription: 'navigationIconContentDescription',
  },
};

/** The v1 fields the library no longer has (they became child markings or were removed), per component id. */
export const V1_DROPPED_FIELDS: Record<string, readonly string[]> = {
  badge: ['style'],
  // C3 of #5493 (decision 29): `hasText` became `initialText`, which v1 does not have.
  'secure-text-field': ['hasText'],
  'top-app-bar': [
    'actionIcon1',
    'actionIcon1Description',
    'actionIcon2',
    'actionIcon2Description',
  ],
  'bottom-app-bar': [
    'actionIcon1',
    'actionIcon1Description',
    'actionIcon2',
    'actionIcon2Description',
    'actionIcon3',
    'actionIcon3Description',
    'actionIcon4',
    'actionIcon4Description',
  ],
};

const iconButtonValues = (suffix: string): Record<string, string> => ({
  standard: suffix,
  filled: `Filled${suffix}`,
  tonal: `FilledTonal${suffix}`,
  outlined: `Outlined${suffix}`,
});

/** Value renames of the fields that became a `composable` selector: v1 key → v1 value → the function name. */
export const V1_VALUE_RENAMES: Record<string, Record<string, Record<string, string>>> = {
  button: {
    style: {
      filled: 'Button',
      tonal: 'FilledTonalButton',
      outlined: 'OutlinedButton',
      text: 'TextButton',
      elevated: 'ElevatedButton',
    },
  },
  fab: {
    size: {
      small: 'SmallFloatingActionButton',
      regular: 'FloatingActionButton',
      large: 'LargeFloatingActionButton',
    },
  },
  chip: {
    style: {
      assist: 'AssistChip',
      'assist-elevated': 'ElevatedAssistChip',
      filter: 'FilterChip',
      'filter-elevated': 'ElevatedFilterChip',
      input: 'InputChip',
      suggestion: 'SuggestionChip',
      'suggestion-elevated': 'ElevatedSuggestionChip',
    },
  },
  card: { style: { filled: 'Card', elevated: 'ElevatedCard', outlined: 'OutlinedCard' } },
  'bottom-sheet': {
    style: { modal: 'ModalBottomSheet', standard: 'BottomSheetScaffold' },
  },
  'icon-button': { style: iconButtonValues('IconButton') },
  'icon-toggle-button': { style: iconButtonValues('IconToggleButton') },
  'date-picker': { selection: { single: 'DatePicker', range: 'DateRangePicker' } },
  divider: {
    orientation: { horizontal: 'HorizontalDivider', vertical: 'VerticalDivider' },
  },
  carousel: {
    style: {
      'multi-browse': 'HorizontalMultiBrowseCarousel',
      uncontained: 'HorizontalUncontainedCarousel',
      'centered-hero': 'HorizontalCenteredHeroCarousel',
    },
  },
  'dropdown-menu': { style: { menu: 'DropdownMenu', exposed: 'ExposedDropdownMenu' } },
  'alert-dialog': { style: { standard: 'AlertDialog', basic: 'BasicAlertDialog' } },
  'navigation-drawer': {
    style: {
      modal: 'ModalNavigationDrawer',
      dismissible: 'DismissibleNavigationDrawer',
      permanent: 'PermanentNavigationDrawer',
    },
  },
  'navigation-rail': {
    style: {
      rail: 'NavigationRail',
      wide: 'WideNavigationRail',
      'modal-wide': 'ModalWideNavigationRail',
    },
  },
  'progress-indicator': {
    shape: {
      circular: 'CircularProgressIndicator',
      linear: 'LinearProgressIndicator',
    },
  },
  'search-bar': { style: { bar: 'SearchBar', docked: 'DockedSearchBar' } },
  'secure-text-field': {
    style: { filled: 'SecureTextField', outlined: 'OutlinedSecureTextField' },
  },
  'segmented-button': {
    selection: {
      single: 'SingleChoiceSegmentedButtonRow',
      multi: 'MultiChoiceSegmentedButtonRow',
    },
  },
  slider: { type: { single: 'Slider', range: 'RangeSlider' } },
  tabs: {
    style: {
      primary: 'PrimaryTabRow',
      secondary: 'SecondaryTabRow',
      'primary-scrollable': 'PrimaryScrollableTabRow',
      'secondary-scrollable': 'SecondaryScrollableTabRow',
    },
  },
  'text-field': { style: { filled: 'TextField', outlined: 'OutlinedTextField' } },
  'time-picker': { mode: { picker: 'TimePicker', input: 'TimeInput' } },
  tooltip: { style: { plain: 'PlainTooltip', rich: 'RichTooltip' } },
  'top-app-bar': {
    style: {
      small: 'TopAppBar',
      center: 'CenterAlignedTopAppBar',
      medium: 'MediumTopAppBar',
      large: 'LargeTopAppBar',
    },
  },
};

const FILL_OPTION: Record<string, string> = {
  width: 'fillMaxWidth',
  height: 'fillMaxHeight',
};

const renameValue = (id: string, key: string, value: unknown): unknown => {
  const named = V1_VALUE_RENAMES[id]?.[key];
  if (named !== undefined && typeof value === 'string') return named[value] ?? value;
  return value === 'fill' && key in FILL_OPTION ? FILL_OPTION[key] : value;
};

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
  if (Array.isArray(field.options) && (key in FILL_OPTION || V1_VALUE_RENAMES[id]?.[key]))
    out.options = field.options.map((o) => renameValue(id, key, o));
  if ('default' in field) out.default = renameValue(id, key, field.default);
  return out;
}

export const isV1Weight = (field: Raw): boolean => field.key === 'weight';

/** A v1 field the library no longer has (see `V1_DROPPED_FIELDS`). */
export const isV1Dropped = (id: string, field: Raw): boolean =>
  V1_DROPPED_FIELDS[id]?.includes(field.key as string) === true;

/** The values of a v1 example with the renamed keys and options; `weight` is dropped. */
export function renameV1Values(id: string, values: Raw | undefined): Raw {
  const out: Raw = {};
  for (const [k, v] of Object.entries(values ?? {})) {
    if (k === 'weight' || V1_DROPPED_FIELDS[id]?.includes(k)) continue;
    out[V1_FIELD_RENAMES[id]?.[k] ?? k] = renameValue(id, k, v);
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
