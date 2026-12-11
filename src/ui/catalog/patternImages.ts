import { useEffect, useMemo, useState } from 'preact/hooks';
import type {
  ExampleImage,
  ExampleImageKey,
} from '../../canvas/components/exampleImages';
import {
  type Catalog,
  type CatalogPattern,
  type PatternPreview,
  type PatternTreePreview,
  patternPreview,
} from '../../model';
import type { TokenSelection } from '../../model/components/tokens';
import type { PackageImages } from '../../storage/packageImages';
import { type CatalogRenderer, packageImageOptions } from './renderer';

// The images of the open pattern (stage #3658, phase A2, decision 16): only the trees of the pattern whose page is
// open are drawn, one per frame through the Catalog renderer (as the Gallery), the main tree first, cached by
// library@version, pattern, tree, mode and the fonts and images epochs. The list draws nothing: a library with 50
// patterns costs nothing until a page opens.

/** One tree of the pattern as the page shows it: its name and its image, or the problem that kept it from drawing. */
export interface PatternImageItem {
  readonly key: string;
  /** The state's name (else its id); `null` for the main tree. */
  readonly name: string | null;
  /** `null` while `pending`, or when the image could not be drawn. */
  readonly image: ExampleImage | null;
  /** The image is still to be drawn (one per frame). */
  readonly pending: boolean;
  /** The tree's first problem, `null` when it created. */
  readonly problem: string | null;
}

export interface PatternImagesInput {
  readonly catalog: Catalog;
  readonly pattern: CatalogPattern;
  readonly specId: string;
  readonly version: number;
  readonly renderer: CatalogRenderer;
  readonly fontsEpoch: number;
  readonly imagesEpoch: number;
  readonly imageSource: PackageImages | undefined;
  readonly mode: TokenSelection | undefined;
  /** The mode's image cache key (decision 21 of #4347). */
  readonly modeKey: string;
}

export interface PatternImages {
  /** The pattern's drawing; a `{ ok: false }` one holds the pattern's problem and no tree. */
  readonly preview: PatternPreview;
  /** One entry per tree, `image: null` where the drawing is still to come. */
  readonly items: readonly PatternImageItem[];
}

const treeKey = (tree: PatternTreePreview): string =>
  tree.stateId === null ? 'tree' : `state:${tree.stateId}`;

/** The image cache key of a tree: the scene of a pattern is `pattern:<id>`, the tree its "example". */
function imageKey(
  input: PatternImagesInput,
  preview: Extract<PatternPreview, { ok: true }>,
  tree: PatternTreePreview,
): ExampleImageKey {
  return {
    specId: input.specId,
    version: input.version,
    typeId: `pattern:${input.pattern.pattern.id}`,
    example: treeKey(tree),
    width: preview.size.width,
    height: preview.size.height,
    mode: input.modeKey,
    fontsEpoch: input.fontsEpoch,
    imagesEpoch: input.imagesEpoch,
  };
}

function itemOf(tree: PatternTreePreview, image: ExampleImage | null): PatternImageItem {
  return {
    key: treeKey(tree),
    name: tree.name,
    image,
    pending: false,
    problem: tree.problem,
  };
}

/** The tree's item as the cache holds it; `null` while its image is not cached (a tree with a problem needs none). */
function peekItem(
  input: PatternImagesInput,
  preview: Extract<PatternPreview, { ok: true }>,
  tree: PatternTreePreview,
): PatternImageItem | null {
  if (tree.scene === null) return itemOf(tree, null);
  const image = input.renderer.cache.peek(imageKey(input, preview, tree));
  return image === null ? null : itemOf(tree, image);
}

/** The tree's item, rasterized now when the cache does not hold it. */
function drawItem(
  input: PatternImagesInput,
  preview: Extract<PatternPreview, { ok: true }>,
  tree: PatternTreePreview,
): PatternImageItem {
  const { scene } = tree;
  if (scene === null) return itemOf(tree, null);
  let image: ExampleImage | null;
  try {
    image = input.renderer.cache.get(
      imageKey(input, preview, tree),
      () => scene,
      packageImageOptions(input.specId, input.imageSource),
    );
  } catch {
    image = null;
  }
  return itemOf(tree, image);
}

/** The previews already computed, by pattern, then by drawing mode: reopening a page does not create the trees again. */
const previews = new WeakMap<
  CatalogPattern,
  {
    readonly measure: unknown;
    /** The fonts epoch the scenes were laid out under: text measured before a font loaded has other line breaks. */
    readonly fontsEpoch: number;
    readonly byMode: Map<string, PatternPreview>;
  }
>();

function previewOf(input: PatternImagesInput): PatternPreview {
  const { pattern, renderer, modeKey } = input;
  let held = previews.get(pattern);
  if (held?.measure !== renderer.measure || held.fontsEpoch !== input.fontsEpoch) {
    held = { measure: renderer.measure, fontsEpoch: input.fontsEpoch, byMode: new Map() };
    previews.set(pattern, held);
  }
  let preview = held.byMode.get(modeKey);
  if (preview === undefined) {
    preview = patternPreview({
      catalog: input.catalog,
      pattern,
      measure: renderer.measure,
      mode: input.mode,
    });
    held.byMode.set(modeKey, preview);
  }
  return preview;
}

interface Progress {
  readonly base: readonly (PatternImageItem | null)[];
  readonly items: readonly (PatternImageItem | null)[];
}

/**
 * The images of a pattern's trees, `null` where the image is still to be drawn: the cached ones come at once and the
 * rest is drawn one per frame, the main tree first. Any change of the inputs cancels the pending frame and starts over.
 */
export function usePatternImages(input: PatternImagesInput): PatternImages {
  const { catalog, pattern, specId, version, renderer, fontsEpoch, imagesEpoch } = input;
  const { imageSource, mode, modeKey } = input;
  const { preview, trees, initial } = useMemo(() => {
    const drawn = previewOf(input);
    const list = drawn.ok ? drawn.trees : [];
    return {
      preview: drawn,
      trees: list,
      initial: list.map((tree) => (drawn.ok ? peekItem(input, drawn, tree) : null)),
    };
    // `input` is made of exactly these inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    catalog,
    pattern,
    specId,
    version,
    renderer,
    fontsEpoch,
    imagesEpoch,
    imageSource,
    mode,
    modeKey,
  ]);
  const [progress, setProgress] = useState<Progress>({ base: initial, items: initial });
  useEffect(() => {
    if (!preview.ok || !initial.includes(null)) return undefined;
    let items = initial;
    let stopped = false;
    let cancel = () => undefined as void;
    const step = () => {
      const index = items.indexOf(null);
      const tree = trees[index];
      if (stopped || tree === undefined) return;
      items = items.map((item, i) =>
        i === index ? drawItem(input, preview, tree) : item,
      );
      setProgress({ base: initial, items });
      if (items.includes(null)) cancel = renderer.frame(step);
    };
    cancel = renderer.frame(step);
    return () => {
      stopped = true;
      cancel();
    };
    // Same inputs as the memo above: `initial` changes with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  const shown = progress.base === initial ? progress.items : initial;
  return {
    preview,
    items: trees.map((tree, i) => shown[i] ?? { ...itemOf(tree, null), pending: true }),
  };
}
