// SL7 of #1080: the six Material 3 (Compose) types that gain named slots (`bottom-app-bar`, `top-app-bar`, `scaffold`,
// `switch`, `swipe-to-dismiss` and `bottom-sheet`) draw, without child markings, exactly as before. The reference
// (`tests/fixtures/material3-slots-before.json`) was recorded **before** the library moved to the slots, from the MCP
// raster (embedded Roboto, zoom 1): one hash per case and mode. It is never regenerated after the move: a hash that
// changes is a defect of the `fallback`, not a reference to update.
import { createHash } from 'node:crypto';
import { createRaster } from '../../mcp/image/raster';
import { paintScene } from '../../mcp/image/sceneRaster';
import { createFontBook, measurerFor } from '../../mcp/image/textMeasurer';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import { instantiate } from '../../src/model/components/instantiate';
import { fitComponentSize } from '../../src/model/components/sizing';
import { resolveTokens } from '../../src/model/components/tokens';
import { defaultValues } from '../../src/model/libraryDrawing';
import { files } from './material3Library';

export const SLOT_TYPES = [
  'bottom-app-bar',
  'top-app-bar',
  'scaffold',
  'switch',
  'swipe-to-dismiss',
  'bottom-sheet',
  // B1 of #5319 (decision 16): the four types that gain content slots.
  'card',
  'list-item',
  'alert-dialog',
  'navigation-drawer',
] as const;
export type SlotType = (typeof SLOT_TYPES)[number];
export type Mode = 'light' | 'dark';

const FOUR = {
  actionIcon1: 'home',
  actionIcon2: 'search',
  actionIcon3: 'person',
  actionIcon4: 'menu',
};
const ITEMS = [
  { label: 'Favorites', icon: 'favorite' },
  { label: 'Edit', icon: 'edit' },
  { label: 'Settings', icon: 'settings' },
];

/** The cases of each type: the values (over the fields' defaults) that the reference hashes. */
export const CASES: Record<SlotType, Record<string, Record<string, unknown>>> = {
  'bottom-app-bar': {
    empty: {},
    preview: {
      actionIcon1: 'check',
      actionIcon2: 'edit',
      actionIcon3: 'favorite',
      floatingActionButton: 'add',
    },
    four: FOUR,
    'four-fab': { ...FOUR, floatingActionButton: 'add' },
    fab: { floatingActionButton: 'add' },
    one: { actionIcon1: 'check' },
  },
  'top-app-bar': {
    'small-empty': { composable: 'TopAppBar' },
    'small-full': {
      composable: 'TopAppBar',
      title: 'Home',
      navigationIcon: 'menu',
      actionIcon1: 'search',
      actionIcon2: 'more_vert',
    },
    'center-full': {
      composable: 'CenterAlignedTopAppBar',
      title: 'Home',
      navigationIcon: 'arrow_back',
      actionIcon1: 'search',
      actionIcon2: 'more_vert',
    },
    'center-one': {
      composable: 'CenterAlignedTopAppBar',
      title: 'Home',
      actionIcon1: 'search',
    },
    'medium-full': {
      composable: 'MediumTopAppBar',
      title: 'Home',
      navigationIcon: 'menu',
      actionIcon1: 'search',
      actionIcon2: 'more_vert',
    },
    'large-full': {
      composable: 'LargeTopAppBar',
      title: 'Home',
      navigationIcon: 'menu',
      actionIcon1: 'search',
      actionIcon2: 'more_vert',
    },
    subtitle: {
      composable: 'TopAppBar',
      title: 'Home',
      subtitle: 'Inbox',
      navigationIcon: 'menu',
    },
  },
  scaffold: {
    end: { floatingActionButtonPosition: 'End' },
    center: { floatingActionButtonPosition: 'Center' },
    start: { floatingActionButtonPosition: 'Start' },
    'end-overlay': { floatingActionButtonPosition: 'EndOverlay' },
    primary: { containerColor: 'primary' },
  },
  switch: {
    off: { checked: 'false', label: 'Notifications' },
    on: { checked: 'true', label: 'Notifications' },
    'on-icon': { checked: 'true', thumbContent: 'true', label: 'Notifications' },
    'off-icon': { checked: 'false', thumbContent: 'true' },
    'on-disabled': { checked: 'true', enabled: 'false' },
    'off-disabled-icon': { checked: 'false', enabled: 'false', thumbContent: 'true' },
    pressed: { checked: 'true', interaction: 'pressed' },
    focused: { checked: 'false', interaction: 'focused', thumbContent: 'true' },
  },
  // LA4 (#3177): the type's `sizing` follows its Width option, whose default `wrap` hugs the content; `fillMaxWidth` keeps the 360 wide
  // drawing that the reference recorded.
  'swipe-to-dismiss': {
    settled: {
      width: 'fillMaxWidth',
      headlineContent: 'Team meeting',
      supportingContent: 'Today, 2 pm',
      backgroundContent: 'delete',
    },
    'start-to-end': {
      width: 'fillMaxWidth',
      headlineContent: 'Team meeting',
      supportingContent: 'Today, 2 pm',
      initialValue: 'StartToEnd',
      backgroundContent: 'check',
    },
    'end-to-start': {
      width: 'fillMaxWidth',
      headlineContent: 'Team meeting',
      supportingContent: 'Today, 2 pm',
      initialValue: 'EndToStart',
      backgroundContent: 'delete',
    },
    'end-to-start-no-icon': {
      width: 'fillMaxWidth',
      headlineContent: 'Team meeting',
      initialValue: 'EndToStart',
    },
    'end-to-start-disabled': {
      width: 'fillMaxWidth',
      headlineContent: 'Team meeting',
      initialValue: 'EndToStart',
      enableDismissFromEndToStart: 'false',
      backgroundContent: 'delete',
    },
  },
  'bottom-sheet': {
    modal: { title: 'Share', composable: 'ModalBottomSheet', items: ITEMS },
    standard: { title: 'Share', composable: 'BottomSheetScaffold', items: ITEMS },
    'no-handle': { title: 'Share', dragHandle: 'false', items: ITEMS },
    'no-title': { composable: 'ModalBottomSheet', items: ITEMS.slice(0, 1) },
    empty: { composable: 'ModalBottomSheet' },
  },
  card: {
    filled: {
      title: 'Praia do Rosa',
      subtitle: 'Santa Catarina',
      supportingText: 'Sunny weekend.',
    },
    elevated: {
      composable: 'ElevatedCard',
      title: 'Praia do Rosa',
      supportingText: 'Sunny weekend.',
    },
    outlined: {
      composable: 'OutlinedCard',
      title: 'Praia do Rosa',
      subtitle: 'Santa Catarina',
    },
    'title-only': { title: 'Praia do Rosa' },
    empty: {},
  },
  'list-item': {
    'headline-only': { headlineContent: 'Inbox' },
    'two-lines': { headlineContent: 'Inbox', supportingContent: 'Unread messages' },
    'three-lines': {
      overlineContent: 'Mail',
      headlineContent: 'Inbox',
      supportingContent: 'Unread messages',
    },
    'leading-icon': { headlineContent: 'Inbox', leadingContentIcon: 'home' },
    'leading-image': {
      headlineContent: 'Inbox',
      leadingContentImage: 'https://example.com/a.jpg',
    },
    'trailing-text': { headlineContent: 'Inbox', trailingContentText: '100+' },
    'trailing-icon': { headlineContent: 'Inbox', trailingContentIcon: 'check' },
    both: {
      headlineContent: 'Inbox',
      supportingContent: 'Unread messages',
      leadingContentIcon: 'person',
      trailingContentText: '12',
      trailingContentIcon: 'check',
    },
    focused: {
      headlineContent: 'Inbox',
      leadingContentIcon: 'home',
      interaction: 'focused',
    },
    empty: {},
  },
  'alert-dialog': {
    basic: {
      title: 'Discard draft?',
      text: 'The draft will be deleted.',
      confirmButton: 'Discard',
      dismissButton: 'Cancel',
    },
    icon: {
      title: 'Discard draft?',
      text: 'The draft will be deleted.',
      confirmButton: 'Discard',
      dismissButton: 'Cancel',
      icon: 'delete',
    },
    'no-text': { title: 'Discard draft?', confirmButton: 'Discard' },
    'no-title': { text: 'The draft will be deleted.', confirmButton: 'OK' },
    empty: {},
  },
  'navigation-drawer': {
    default: {},
    headline: { headline: 'Mail' },
    // A4 (#5493): the `items` case left with the table; the destinations are children (`navigation-drawer-item`).
    focused: { headline: 'Mail', interaction: 'focused' },
  },
};

const book = createFontBook();
const measure = measurerFor(book);
const catalog = buildCatalog(files);

/** The raster of one case, drawn at the fitted size, with the MCP font, over white at zoom 1. */
export function renderCase(id: SlotType, values: Record<string, unknown>, mode: Mode) {
  const entry = findEntry(catalog, id);
  const library = catalog.library;
  if (entry?.component == null || library === null) throw new Error(`no ${id}`);
  const options = {
    measure,
    tokens: resolveTokens(library.tokens, {}, mode),
    ...(library.icons === undefined ? {} : { icons: library.icons }),
  };
  const all = { ...defaultValues(entry.type), ...values } as never;
  const fit = fitComponentSize(entry.component, all, options);
  const size = {
    width: fit?.width ?? entry.component.size.width,
    height: fit?.height ?? entry.component.size.height,
  };
  const drawing = instantiate(entry.component, all, { x: 0, y: 0, ...size }, options);
  const raster = createRaster(size.width, size.height);
  raster.data.fill(255);
  paintScene(raster, [{ root: drawing.root }], measure, {
    scaleX: 1,
    scaleY: 1,
    clip: { x: 0, y: 0, ...size },
    fonts: book,
  });
  return { raster, size, warnings: drawing.warnings };
}

/** `<width>x<height>:<sha1 of the pixels>`: what the reference stores per case and mode. */
export function rasterKey(
  id: SlotType,
  values: Record<string, unknown>,
  mode: Mode,
): string {
  const { raster, size } = renderCase(id, values, mode);
  const hash = createHash('sha1').update(raster.data).digest('hex');
  return `${size.width}x${size.height}:${hash}`;
}

/** Every `<type>/<case>/<mode>` key of the reference. */
export function referenceKeys(): string[] {
  return SLOT_TYPES.flatMap((id) =>
    Object.keys(CASES[id]).flatMap((name) =>
      (['light', 'dark'] as const).map((mode) => `${id}/${name}/${mode}`),
    ),
  );
}

export function rasterOfKey(key: string): string {
  const [id, name, mode] = key.split('/') as [SlotType, string, Mode];
  const values = CASES[id][name];
  if (values === undefined) throw new Error(`no case ${key}`);
  return rasterKey(id, values, mode);
}
