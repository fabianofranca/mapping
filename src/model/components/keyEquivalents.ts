// The standard vocabulary (stage #3088, FD1): where each key and value of the component format
// sits against the vocabularies an author already knows (CSS, Compose, SwiftUI, Flutter and the
// plain words of an auto-layout frame). One source for three readers: the table "Equivalents in
// other vocabularies" in `docs/COMPONENT-FORMAT.md` (a test compares the two cell by cell), the
// hints of the parser (`unknown key: justifyContent; this format uses layout.justify`) and the
// model page. Pure data and pure functions; no DOM. A cell with no equivalent is `null` (shown
// as `—`), never a guess; no design tool is named.

/** Where a key is written: the object that holds it. */
export type KeyPlace =
  'node' | 'layout' | 'font' | 'stroke' | 'shadow' | 'repeat' | 'instance' | 'expression';

export interface KeyEquivalent {
  /** The key as the format writes it (`justify`). */
  readonly key: string;
  /** When the row is one value of the key and that value is the concept (`hug` of `width`). */
  readonly value?: string;
  /** The object that holds the key; `instance` is the file root's `size`, `minSize` and `sizing`. */
  readonly at: KeyPlace;
  /** The cells: Markdown text, or `null` when the vocabulary has nothing for it. */
  readonly css: string | null;
  readonly compose: string | null;
  readonly swiftui: string | null;
  readonly flutter: string | null;
  /** The generic words of an auto-layout frame: "hug contents", "fill container", "fixed size". */
  readonly autoLayout: string | null;
  /** The names an author may write by habit, camelCase and kebab-case as a JSON key takes them. */
  readonly foreign: readonly string[];
}

/** camelCase and kebab-case of each name given in kebab-case (`justify-content`). */
function names(...kebab: readonly string[]): readonly string[] {
  const out: string[] = [];
  for (const name of kebab) {
    const camel = name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    for (const form of [camel, name]) if (!out.includes(form)) out.push(form);
  }
  return out;
}

interface Cells {
  readonly css?: string | null;
  readonly compose?: string | null;
  readonly swiftui?: string | null;
  readonly flutter?: string | null;
  readonly auto?: string | null;
}

function row(
  at: KeyPlace,
  key: string,
  cells: Cells,
  foreign: readonly string[] = [],
  value?: string,
): KeyEquivalent {
  return {
    key,
    ...(value === undefined ? {} : { value }),
    at,
    css: cells.css ?? null,
    compose: cells.compose ?? null,
    swiftui: cells.swiftui ?? null,
    flutter: cells.flutter ?? null,
    autoLayout: cells.auto ?? null,
    foreign,
  };
}

const layout = (key: string, cells: Cells, foreign?: readonly string[]): KeyEquivalent =>
  row('layout', key, cells, foreign);
const node = (
  key: string,
  cells: Cells,
  foreign?: readonly string[],
  value?: string,
): KeyEquivalent => row('node', key, cells, foreign, value);
const font = (key: string, cells: Cells, foreign?: readonly string[]): KeyEquivalent =>
  row('font', key, cells, foreign);

/** The rows of a node's `width` and `height`: the key, then the values that are a concept. */
function axis(key: 'width' | 'height'): readonly KeyEquivalent[] {
  const vertical = key === 'height';
  const Dim = vertical ? 'Height' : 'Width';
  const sizing = vertical ? 'layoutSizingVertical' : 'layoutSizingHorizontal';
  return [
    node(
      key,
      {
        css: `\`${key}\``,
        compose: `\`Modifier.${key}\``,
        swiftui: `\`.frame(${key}:)\``,
        flutter: `\`SizedBox(${key})\``,
        auto: 'fixed size',
      },
      names(sizing.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)),
    ),
    node(
      key,
      {
        css: `\`${key}: fit-content\``,
        compose: `\`Modifier.wrapContent${Dim}()\``,
        swiftui: 'the default size of a view',
        flutter: `\`${Dim === 'Width' ? 'IntrinsicWidth' : 'IntrinsicHeight'}\``,
        auto: 'hug contents',
      },
      [],
      'hug',
    ),
    node(
      key,
      {
        css: `\`flex: 1\` or \`${key}: 100%\``,
        compose: `\`Modifier.fillMax${Dim}()\``,
        swiftui: `\`.frame(max${Dim}: .infinity)\``,
        flutter: '`Expanded` or `double.infinity`',
        auto: 'fill container',
      },
      [],
      'fill',
    ),
    node(
      key,
      {
        css: `\`${key}: 100%\` (\`flex: 1\` shares; this takes what is left)`,
        compose: `\`Modifier.fillMax${Dim}()\``,
        swiftui: `\`.frame(max${Dim}: .infinity)\``,
        flutter: '`double.infinity`',
        auto: 'fill container (takes what is left)',
      },
      [],
      'fill-max',
    ),
    node(
      key,
      {
        css: `\`${key}: min-content\``,
        compose: `\`IntrinsicSize.Min\``,
        swiftui: '`.fixedSize()`',
        flutter: `\`${Dim === 'Width' ? 'IntrinsicWidth' : 'IntrinsicHeight'}\``,
        auto: null,
      },
      [],
      'min-content',
    ),
    node(
      key,
      {
        css: `\`${key}: max-content\``,
        compose: '`IntrinsicSize.Max`',
        swiftui: '`.fixedSize()`',
        flutter: `\`${Dim === 'Width' ? 'IntrinsicWidth' : 'IntrinsicHeight'}\``,
        auto: null,
      },
      [],
      'max-content',
    ),
  ];
}

export const KEY_EQUIVALENTS: readonly KeyEquivalent[] = [
  // --- layout --------------------------------------------------------------------------
  layout(
    'type',
    {
      css: '`display: flex`, `flex-direction`, `display: grid`',
      compose: '`Row`, `Column`, `Box`, `LazyVerticalGrid`',
      swiftui: '`HStack`, `VStack`, `ZStack`, `LazyVGrid`',
      flutter: '`Row`, `Column`, `Stack`, `GridView`',
      auto: 'horizontal or vertical flow',
    },
    [...names('display', 'flex-direction', 'layout-mode', 'orientation', 'axis')],
  ),
  layout(
    'gap',
    {
      css: '`gap`, `column-gap`',
      compose: '`Arrangement.spacedBy`',
      swiftui: '`spacing:`',
      flutter: '`spacing`',
      auto: 'spacing between items',
    },
    names('spacing', 'item-spacing', 'column-gap', 'row-gap'),
  ),
  layout(
    'padding',
    {
      css: '`padding`',
      compose: '`Modifier.padding`',
      swiftui: '`.padding`',
      flutter: '`Padding`, `EdgeInsets`',
      auto: 'padding',
    },
    names(
      'padding-left',
      'padding-right',
      'padding-top',
      'padding-bottom',
      'padding-horizontal',
      'padding-vertical',
      'content-padding',
      'edge-insets',
    ),
  ),
  layout(
    'align',
    {
      css: '`align-items`',
      compose: '`verticalAlignment`, `horizontalAlignment`',
      swiftui: '`alignment:`',
      flutter: '`crossAxisAlignment`',
      auto: 'alignment across the flow',
    },
    names(
      'align-items',
      'cross-axis-alignment',
      'vertical-alignment',
      'horizontal-alignment',
      'counter-axis-align-items',
      'alignment',
    ),
  ),
  layout(
    'justify',
    {
      css: '`justify-content`',
      compose: '`horizontalArrangement`, `verticalArrangement`',
      swiftui: '`Spacer`',
      flutter: '`mainAxisAlignment`',
      auto: 'distribution along the flow',
    },
    names(
      'justify-content',
      'main-axis-alignment',
      'horizontal-arrangement',
      'vertical-arrangement',
      'primary-axis-align-items',
      'arrangement',
    ),
  ),
  layout(
    'reverse',
    {
      css: '`row-reverse`, `column-reverse`',
      compose: '`reverseLayout`',
      flutter: '`reverse`',
      auto: 'reverse order',
    },
    names('reverse-layout', 'reversed', 'is-reversed'),
  ),
  layout(
    'wrap',
    {
      css: '`flex-wrap`',
      compose: '`FlowRow`, `FlowColumn`',
      flutter: '`Wrap`',
      auto: 'wrap',
    },
    names('flex-wrap', 'layout-wrap'),
  ),
  layout(
    'lineGap',
    {
      css: '`row-gap`',
      compose: '`verticalArrangement = Arrangement.spacedBy`',
      flutter: '`runSpacing`',
      auto: 'spacing between lines',
    },
    names('row-gap', 'run-spacing', 'counter-axis-spacing'),
  ),
  layout(
    'maxPerLine',
    { compose: '`maxItemsInEachRow`' },
    names('max-items-in-each-row', 'max-items-in-each-column', 'items-per-row'),
  ),
  layout('maxLines', { compose: '`maxLines` of `FlowRow`' }, [
    ...names('max-rows'),
    'maxLines',
  ]),
  layout(
    'columns',
    {
      css: '`grid-template-columns: repeat(n, 1fr)`',
      compose: '`GridCells.Fixed(n)`',
      swiftui: '`GridItem` repeated n times',
      flutter: '`crossAxisCount`',
    },
    names('grid-template-columns', 'cross-axis-count', 'column-count'),
  ),
  layout(
    'minColumnWidth',
    {
      css: '`repeat(auto-fit, minmax(<n>px, 1fr))`',
      compose: '`GridCells.Adaptive(<n>.dp)`',
      swiftui: '`GridItem(.adaptive(minimum:))`',
    },
    names('min-column-width', 'grid-auto-columns'),
  ),
  layout(
    'rows',
    {
      css: '`grid-template-rows`',
      compose: '`LazyHorizontalGrid(GridCells.Fixed(n))`',
      swiftui: '`LazyHGrid`',
    },
    names('grid-template-rows', 'row-count'),
  ),
  layout(
    'minRowHeight',
    {
      css: '`repeat(auto-fit, minmax(<n>px, 1fr))` on rows',
      compose: '`LazyHorizontalGrid(GridCells.Adaptive(<n>.dp))`',
      swiftui: '`LazyHGrid` with `GridItem(.adaptive(minimum:))`',
    },
    names('min-row-height', 'grid-auto-rows'),
  ),
  // --- sizing and placement ------------------------------------------------------------
  node(
    'clip',
    {
      css: '`overflow: hidden`',
      compose: '`Modifier.clipToBounds()`',
      swiftui: '`.clipped()`',
      flutter: '`ClipRect`, `clipBehavior`',
      auto: 'clip content',
    },
    names(
      'clip-content',
      'clips-content',
      'clips-to-bounds',
      'clip-to-bounds',
      'clip-behavior',
    ),
  ),
  ...axis('width'),
  ...axis('height'),
  node(
    'minWidth',
    {
      css: '`min-width`',
      compose: '`Modifier.widthIn(min = …)`',
      swiftui: '`.frame(minWidth:)`',
      flutter: '`BoxConstraints(minWidth:)`',
      auto: 'minimum width',
    },
    ['min-width'],
  ),
  node(
    'maxWidth',
    {
      css: '`max-width`',
      compose: '`Modifier.widthIn(max = …)`',
      swiftui: '`.frame(maxWidth:)`',
      flutter: '`BoxConstraints(maxWidth:)`',
      auto: 'maximum width',
    },
    ['max-width'],
  ),
  node(
    'minHeight',
    {
      css: '`min-height`',
      compose: '`Modifier.heightIn(min = …)`',
      swiftui: '`.frame(minHeight:)`',
      flutter: '`BoxConstraints(minHeight:)`',
      auto: 'minimum height',
    },
    ['min-height'],
  ),
  node(
    'maxHeight',
    {
      css: '`max-height`',
      compose: '`Modifier.heightIn(max = …)`',
      swiftui: '`.frame(maxHeight:)`',
      flutter: '`BoxConstraints(maxHeight:)`',
      auto: 'maximum height',
    },
    ['max-height'],
  ),
  node(
    'span',
    {
      css: '`grid-column: span n`',
      compose: '`GridItemSpan(n)`',
      swiftui: '`.gridCellColumns(n)`',
    },
    names('grid-column', 'col-span', 'column-span', 'grid-cell-columns'),
  ),
  node(
    'weight',
    {
      css: '`flex-grow`',
      compose: '`Modifier.weight`',
      swiftui: '`.layoutPriority` (≈)',
      flutter: '`Expanded(flex:)`',
      auto: 'fill container (share of the space)',
    },
    names('flex-grow', 'flex', 'layout-grow', 'flex-weight'),
  ),
  node(
    'weightFill',
    {
      css: '`flex: 0 1 auto` with `min-width: 0` (≈: CSS shrinks in proportion)',
      compose: '`Modifier.weight(w, fill = false)`',
      swiftui: "a `Text`'s default in an `HStack` (≈)",
      flutter: '`Flexible(flex: w, fit: FlexFit.loose)`',
      auto: 'hug, shrinking at the share',
    },
    [],
    'false',
  ),
  node(
    'position',
    {
      css: '`position: absolute`',
      compose: '`Box` with `Modifier.align`',
      swiftui: '`.overlay`',
      flutter: '`Positioned`',
      auto: 'absolute position',
    },
    names('layout-positioning'),
  ),
  node(
    'anchors',
    {
      css: '`top`, `right`, `bottom`, `left`, `inset`',
      compose: '`Modifier.align`, `Modifier.offset`',
      swiftui: '`.position`, `.offset`',
      flutter: '`Positioned(top:, left:)`',
      auto: 'constraints (pin to the edges)',
    },
    ['top', 'left', 'right', 'bottom', 'inset', 'constraints'],
  ),
  node(
    'ignorePadding',
    {
      css: 'negative margin (≈)',
      compose: '`Modifier.layout` with `offset` (≈)',
    },
    names('full-bleed', 'negative-margin'),
  ),
  node('overflow', {}),
  // --- style ---------------------------------------------------------------------------
  node(
    'fill',
    {
      css: '`background`, `background-color`',
      compose: '`Modifier.background`',
      swiftui: '`.background`, `.fill`',
      flutter: '`BoxDecoration(color:)`, `ColoredBox`',
      auto: 'fill',
    },
    names('background', 'background-color', 'fills', 'bg'),
  ),
  node(
    'stroke',
    {
      css: '`border`, `outline`',
      compose: '`Modifier.border`',
      swiftui: '`.stroke`, `.border`',
      flutter: '`Border`, `BorderSide`',
      auto: 'stroke',
    },
    names('border', 'outline', 'strokes', 'border-color', 'border-width'),
  ),
  row(
    'stroke',
    'align',
    {
      css: '`outline-offset` (≈)',
      swiftui: '`strokeBorder` (inside), `stroke` (center)',
      flutter: '`BorderSide.strokeAlign`',
      auto: 'stroke position: inside, center, outside',
    },
    names('stroke-align', 'border-position'),
  ),
  row(
    'stroke',
    'sides',
    {
      css: '`border-top`, `border-right`, `border-bottom`, `border-left`',
      flutter: '`Border(top:, right:, bottom:, left:)`',
      auto: 'individual strokes',
    },
    names('border-sides', 'stroke-sides', 'individual-strokes'),
  ),
  node(
    'cornerRadius',
    {
      css: '`border-radius`',
      compose: '`RoundedCornerShape`',
      swiftui: '`.cornerRadius`, `RoundedRectangle`',
      flutter: '`BorderRadius`',
      auto: 'corner radius',
    },
    names('border-radius', 'radius', 'corner-radius', 'corner-radii'),
  ),
  node(
    'shadow',
    {
      css: '`box-shadow`',
      compose: '`Modifier.shadow`',
      swiftui: '`.shadow`',
      flutter: '`BoxShadow`',
      auto: 'drop shadow',
    },
    names('box-shadow', 'drop-shadow', 'shadows', 'elevation'),
  ),
  row(
    'shadow',
    'inner',
    {
      css: '`box-shadow: inset`',
      swiftui: '`ShadowStyle.inner`',
      auto: 'inner shadow',
    },
    names('is-inner', 'inner-shadow'),
  ),
  row(
    'shadow',
    'spread',
    {
      css: 'the spread of `box-shadow`',
      flutter: '`spreadRadius`',
      auto: 'spread',
    },
    names('spread-radius'),
  ),
  node(
    'opacity',
    {
      css: '`opacity`',
      compose: '`Modifier.alpha`',
      swiftui: '`.opacity`',
      flutter: '`Opacity`',
      auto: 'opacity',
    },
    names('alpha', 'transparency'),
  ),
  node(
    'blendMode',
    {
      css: '`mix-blend-mode`',
      compose: '`BlendMode`',
      swiftui: '`.blendMode`',
      flutter: '`BlendMode`',
      auto: 'blend mode',
    },
    names('mix-blend-mode', 'blend', 'blend-mode'),
  ),
  node(
    'backdropBlur',
    {
      css: '`backdrop-filter: blur()`',
      swiftui: '`.background(.ultraThinMaterial)` (≈)',
      flutter: '`BackdropFilter`',
      auto: 'background blur',
    },
    names('backdrop-filter', 'background-blur'),
  ),
  node(
    'rotation',
    {
      css: '`transform: rotate()`',
      compose: '`Modifier.rotate`',
      swiftui: '`.rotationEffect`',
      flutter: '`Transform.rotate`',
      auto: 'rotation',
    },
    names('rotate', 'angle', 'transform'),
  ),
  node(
    'scale',
    {
      css: '`transform: scale()`',
      compose: '`Modifier.scale`',
      swiftui: '`.scaleEffect`',
      flutter: '`Transform.scale`',
      auto: 'scale',
    },
    names('scale-x', 'scale-y', 'scale-factor', 'transform'),
  ),
  // --- text ----------------------------------------------------------------------------
  font(
    'family',
    {
      css: '`font-family`',
      compose: '`fontFamily`',
      swiftui: '`.font(.custom)`',
      flutter: '`fontFamily`',
      auto: 'font family',
    },
    names('font-family', 'typeface', 'font-name'),
  ),
  font(
    'size',
    {
      css: '`font-size`',
      compose: '`fontSize`',
      swiftui: '`.font(.system(size:))`',
      flutter: '`fontSize`',
      auto: 'font size',
    },
    names('font-size', 'text-size'),
  ),
  font(
    'weight',
    {
      css: '`font-weight`',
      compose: '`fontWeight`',
      swiftui: '`.fontWeight`',
      flutter: '`fontWeight`',
      auto: 'font weight',
    },
    names('font-weight'),
  ),
  font(
    'italic',
    {
      css: '`font-style: italic`',
      compose: '`fontStyle`',
      swiftui: '`.italic()`',
      flutter: '`fontStyle`',
      auto: 'italic',
    },
    names('font-style', 'is-italic'),
  ),
  font(
    'lineHeight',
    {
      css: '`line-height`',
      compose: '`lineHeight`',
      swiftui: '`.lineSpacing` (≈)',
      flutter: '`height`',
      auto: 'line height',
    },
    names('line-height', 'leading'),
  ),
  font(
    'letterSpacing',
    {
      css: '`letter-spacing`',
      compose: '`letterSpacing`',
      swiftui: '`.tracking`',
      flutter: '`letterSpacing`',
      auto: 'letter spacing',
    },
    names('letter-spacing', 'tracking', 'kerning'),
  ),
  font(
    'align',
    {
      css: '`text-align`',
      compose: '`textAlign`',
      swiftui: '`.multilineTextAlignment`',
      flutter: '`textAlign`',
      auto: 'text alignment',
    },
    names('text-align', 'text-alignment'),
  ),
  font(
    'verticalAlign',
    {
      css: '`vertical-align`',
      auto: 'vertical text alignment',
    },
    names('text-align-vertical', 'text-vertical-align', 'vertical-align'),
  ),
  {
    ...font(
      'verticalAlign',
      {
        css: '`text-box-trim`, `text-box-edge: cap` (≈)',
        compose: '`LineHeightStyle.Trim` (≈)',
        flutter: '`TextHeightBehavior` (≈)',
        auto: 'trim to the cap height',
      },
      [],
    ),
    value: 'cap-middle',
  },
  font(
    'decoration',
    {
      css: '`text-decoration`',
      compose: '`textDecoration`',
      swiftui: '`.underline()`, `.strikethrough()`',
      flutter: '`decoration`',
      auto: 'underline and strikethrough',
    },
    names('text-decoration', 'text-decoration-line'),
  ),
  font(
    'wrap',
    {
      css: '`white-space`',
      compose: '`softWrap`',
      flutter: '`softWrap`',
      auto: 'text wrapping',
    },
    names('white-space', 'soft-wrap', 'text-wrap'),
  ),
  font(
    'ellipsis',
    {
      css: '`text-overflow: ellipsis`',
      compose: '`TextOverflow.Ellipsis`',
      swiftui: '`.truncationMode(.tail)`',
      flutter: '`TextOverflow.ellipsis`',
      auto: 'truncate with an ellipsis',
    },
    names('text-overflow'),
  ),
  font(
    'maxLines',
    {
      css: '`-webkit-line-clamp`',
      compose: '`maxLines`',
      swiftui: '`.lineLimit`',
      flutter: '`maxLines`',
      auto: 'maximum lines',
    },
    [...names('number-of-lines', 'line-limit', 'line-clamp'), 'maxLines'],
  ),
  node(
    'baselinePadding',
    {
      compose: '`Modifier.paddingFromBaseline`',
      swiftui: '`.alignmentGuide(.firstTextBaseline)` (≈)',
    },
    names('padding-from-baseline', 'baseline-offset'),
  ),
  // --- the invented names --------------------------------------------------------------
  row(
    'repeat',
    'distribute',
    {
      css: '`flex: 1 1 0` on each row',
      compose: '`Modifier.weight(1f)` on each item',
      flutter: '`Expanded` on each item',
      auto: 'distribute evenly',
    },
    names('distribution'),
  ),
  // Reference only: no object is checked with the `expression` place and `$lines` has no foreign name.
  row('expression', '$lines', {
    compose: '`TextLayoutResult.lineCount`',
    flutter: '`TextPainter.computeLineMetrics()`',
  }),
  row(
    'instance',
    'size',
    {
      css: '`width` and `height` of the root',
      compose: '`Modifier.size`',
      swiftui: '`.frame(width:height:)`',
      flutter: '`SizedBox`',
      auto: 'fixed size of the frame',
    },
    names('dimensions', 'frame', 'default-size'),
  ),
  row(
    'instance',
    'minSize',
    {
      css: '`min-width`, `min-height`',
      compose: '`Modifier.sizeIn(minWidth, minHeight)`',
      swiftui: '`.frame(minWidth:minHeight:)`',
      flutter: '`BoxConstraints(minWidth:, minHeight:)`',
      auto: 'minimum size',
    },
    names('minimum-size', 'min-dimensions'),
  ),
  row(
    'instance',
    'sizing',
    {
      css: '`width` and `height` with `fit-content` or `100%`',
      compose: '`wrapContentSize`, `fillMaxSize`',
      swiftui: '`.fixedSize()`, `.frame(maxWidth: .infinity)`',
      flutter: '`IntrinsicWidth`, `Expanded`',
      auto: 'hug contents, fill container or fixed size',
    },
    names('layout-sizing', 'sizing-mode', 'resizing'),
  ),
];

// ---------------------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------------------

/** Where a value is written: the key that holds it. */
export type ValuePlace =
  | 'layout.type'
  | 'layout.justify'
  | 'layout.align'
  | 'width'
  | 'height'
  | 'sizing.width'
  | 'sizing.height'
  | 'direction'
  | 'repeat.direction';

export interface ValueEquivalent {
  readonly place: ValuePlace;
  /** The value another vocabulary writes. */
  readonly value: string;
  /** What this format writes in its place, as the message shows it. */
  readonly use: string;
}

function values(
  places: readonly ValuePlace[],
  use: string,
  ...foreign: readonly string[]
): readonly ValueEquivalent[] {
  return places.flatMap((place) => foreign.map((value) => ({ place, value, use })));
}

const FLOW_PLACES: readonly ValuePlace[] = ['layout.justify', 'layout.align'];
const SIZE_PLACES: readonly ValuePlace[] = [
  'width',
  'height',
  'sizing.width',
  'sizing.height',
];
const SIZING_PLACES: readonly ValuePlace[] = ['sizing.width', 'sizing.height'];

export const VALUE_EQUIVALENTS: readonly ValueEquivalent[] = [
  ...values(FLOW_PLACES, 'start', 'flex-start', 'leading', 'top', 'left'),
  ...values(FLOW_PLACES, 'end', 'flex-end', 'trailing', 'bottom', 'right'),
  ...values(['layout.type'], 'row', 'horizontal', 'hstack'),
  ...values(['layout.type'], 'column', 'vertical', 'vstack'),
  ...values(['layout.type'], 'none', 'zstack'),
  ...values(['direction'], 'layout.type: row', 'horizontal', 'row'),
  ...values(['direction'], 'layout.type: column', 'vertical', 'column'),
  ...values(['repeat.direction'], 'row', 'horizontal'),
  ...values(['repeat.direction'], 'column', 'vertical'),
  ...values(SIZE_PLACES, 'hug', 'auto', 'fit-content', 'wrap_content', 'wrap-content'),
  ...values(SIZE_PLACES, 'fill', 'match_parent', 'match-parent', 'fill_parent'),
  ...values(SIZING_PLACES, 'fill', '100%'),
  ...values(SIZE_PLACES, '<number>', 'fixed'),
];

// ---------------------------------------------------------------------------------------
// The hints
// ---------------------------------------------------------------------------------------

/** What an object can reach: the places of the rows its foreign names point to, with the path prefix. */
function reach(
  written: KeyPlace,
  nodeType: string | undefined,
): ReadonlyMap<KeyPlace, string> {
  const map = new Map<KeyPlace, string>([[written, '']]);
  if (written !== 'node') return map;
  map.set('stroke', 'stroke.');
  map.set('shadow', 'shadow.');
  if (nodeType === 'frame' || nodeType === 'slot' || nodeType === 'repeat')
    map.set('layout', 'layout.');
  if (nodeType === 'text') map.set('font', 'font.');
  if (nodeType === 'repeat') map.set('repeat', '');
  return map;
}

/**
 * The format's key for a foreign name written in an object: the path from that object
 * (`layout.justify` on a node, `justify` inside `layout`), one entry per row when two
 * rows have the name. Empty when the name is no row's foreign name there. `accepts` are
 * the keys the written object takes (a `none` layout takes three, a text no `clip`): a key of that
 * object that it would refuse is not suggested, and neither is a path into an object (`stroke.`) it has no key for.
 */
export function keyUses(
  written: KeyPlace,
  key: string,
  nodeType?: string,
  accepts?: readonly string[],
): readonly string[] {
  const places = reach(written, nodeType);
  const uses: string[] = [];
  for (const entry of KEY_EQUIVALENTS) {
    const prefix = places.get(entry.at);
    if (prefix === undefined || !entry.foreign.includes(key)) continue;
    if (entry.key === key && entry.at === written) continue;
    // A key of the written object itself is only suggested when that object takes it, and a key of an object
    // inside it (`stroke.align`) only when that object is one the written object takes.
    if (
      accepts !== undefined &&
      !accepts.includes(prefix === '' ? entry.key : prefix.slice(0, -1))
    )
      continue;
    const use = `${prefix}${entry.key}`;
    if (!uses.includes(use)) uses.push(use);
  }
  return uses;
}

/** `keyUses` as one text, the rows joined by " or "; `undefined` when the name is no row's foreign name. */
export function keyUse(
  written: KeyPlace,
  key: string,
  nodeType?: string,
  accepts?: readonly string[],
): string | undefined {
  const uses = keyUses(written, key, nodeType, accepts);
  return uses.length === 0 ? undefined : uses.join(' or ');
}

/** What this format writes in place of a foreign value at that place, or `undefined`. */
export function valueUse(place: ValuePlace, value: string): string | undefined {
  return VALUE_EQUIVALENTS.find((row) => row.place === place && row.value === value)?.use;
}
