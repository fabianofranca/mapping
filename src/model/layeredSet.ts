// A read-only set made of a base set plus a few added ids (stage #4508, SC5): the materialized set of a project that
// adds a few markings to a recent one reads that set through a layer instead of copying it. The layers merge like the
// ones of `layeredMap.ts` (log-structured), so a lookup walks O(log n) sets and an id is copied O(log n) times in all.

/** A layer is merged into the one below it while that one is at most this many times its size. */
const MERGE_FACTOR = 4;

/**
 * A plain `root` with `layers` of added ids on top, oldest first. The ids of a layer are never in the sets below it, so
 * the iteration order is the root's, then each layer's. Immutable: the one private field only caches the flattened set
 * the first iteration builds.
 */
class LayeredSet implements ReadonlySet<string> {
  private flat: Set<string> | undefined;

  constructor(
    readonly root: ReadonlySet<string>,
    readonly layers: readonly ReadonlySet<string>[],
    readonly size: number,
  ) {}

  has(id: string): boolean {
    for (const layer of this.layers) if (layer.has(id)) return true;
    return this.root.has(id);
  }

  private flattened(): Set<string> {
    if (this.flat === undefined) {
      const flat = new Set(this.root);
      for (const layer of this.layers) for (const id of layer) flat.add(id);
      this.flat = flat;
    }
    return this.flat;
  }

  forEach(
    callback: (value: string, key: string, set: ReadonlySet<string>) => void,
    thisArg?: unknown,
  ): void {
    for (const id of this) callback.call(thisArg, id, id, this);
  }

  entries(): SetIterator<[string, string]> {
    return this.flattened().entries();
  }

  keys(): SetIterator<string> {
    return this.flattened().values();
  }

  values(): SetIterator<string> {
    return this.flattened().values();
  }

  [Symbol.iterator](): SetIterator<string> {
    return this.flattened().values();
  }
}

/**
 * `base` plus `added` (ids `base` does not have): the same members and order as a set copied from `base` with each id
 * added. The new layer is merged into the layer below while that one is at most `MERGE_FACTOR` times its size (and into
 * the root when it reaches 1/`MERGE_FACTOR` of the root's size).
 */
export function layeredSet(
  base: ReadonlySet<string>,
  added: ReadonlySet<string>,
): ReadonlySet<string> {
  if (added.size === 0) return base;
  const root = base instanceof LayeredSet ? base.root : base;
  const layers = base instanceof LayeredSet ? [...base.layers] : [];
  const size = base.size + added.size;
  let top: ReadonlySet<string> = added;
  for (;;) {
    const below =
      layers.length > 0 ? (layers[layers.length - 1] as ReadonlySet<string>) : root;
    if (below.size > MERGE_FACTOR * top.size) break;
    if (layers.length === 0) return new Set([...root, ...top]);
    layers.pop();
    top = new Set([...below, ...top]);
  }
  layers.push(top);
  return new LayeredSet(root, layers, size);
}
