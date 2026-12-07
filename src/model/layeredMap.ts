// A read-only map made of a base map plus a few changes (stage #3560, phase BL2): the index of a project that differs
// from a recent one by a handful of items reads the recent index through this layer instead of copying it. The layers
// are merged like the levels of a log-structured tree: a new layer is merged into the one below it while that one is
// not more than `MERGE_FACTOR` times its size, so a lookup walks O(log n) maps and every entry is copied O(log n)
// times in all (a layer that grows to 1/MERGE_FACTOR of the root's size is merged into the root, a plain map).

/** A layer is merged into the one below it while that one is at most this many times its size (stage #4157, CM4). */
const MERGE_FACTOR = 4;

/**
 * A plain `root` with `layers` of changes on top, oldest first: a key in a layer takes that value (it keeps its place in
 * the iteration order when an earlier layer or the root already has it; a new key comes after the earlier ones). Nothing
 * is ever removed. Immutable: the one private field only caches the flattened map the first iteration builds.
 */
class LayeredMap<K, V> implements ReadonlyMap<K, V> {
  private flat: Map<K, V> | undefined;

  constructor(
    readonly root: ReadonlyMap<K, V>,
    readonly layers: readonly ReadonlyMap<K, V>[],
    readonly size: number,
  ) {}

  get(key: K): V | undefined {
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const layer = this.layers[i] as ReadonlyMap<K, V>;
      const value = layer.get(key);
      if (value !== undefined || layer.has(key)) return value;
    }
    return this.root.get(key);
  }

  has(key: K): boolean {
    for (const layer of this.layers) if (layer.has(key)) return true;
    return this.root.has(key);
  }

  forEach(
    callback: (value: V, key: K, map: ReadonlyMap<K, V>) => void,
    thisArg?: unknown,
  ): void {
    for (const [key, value] of this) callback.call(thisArg, value, key, this);
  }

  /** The flattened map, built on the first iteration and kept: the instance never changes, so neither does it. */
  private flattened(): Map<K, V> {
    return (this.flat ??= flatten(this.root, this.layers));
  }

  entries(): MapIterator<[K, V]> {
    return this.flattened().entries();
  }

  keys(): MapIterator<K> {
    return this.flattened().keys();
  }

  values(): MapIterator<V> {
    return this.flattened().values();
  }

  [Symbol.iterator](): MapIterator<[K, V]> {
    return this.entries();
  }
}

/** One plain map with the root's entries, then each layer's set on it (an existing key keeps its place). */
function flatten<K, V>(
  root: ReadonlyMap<K, V>,
  layers: readonly ReadonlyMap<K, V>[],
): Map<K, V> {
  const flat = new Map(root);
  for (const layer of layers) for (const [key, value] of layer) flat.set(key, value);
  return flat;
}

/**
 * `base` with `changes` applied: the same entries and order as a map built by setting each change on a copy of `base`.
 * The new layer is merged into the layer below while that one is at most `MERGE_FACTOR` times its size (and into the
 * root when it reaches 1/`MERGE_FACTOR` of the root's size), so the work of a long run of small changes is
 * O(change · log n) per version.
 */
export function layered<K, V>(
  base: ReadonlyMap<K, V>,
  changes: ReadonlyMap<K, V>,
): ReadonlyMap<K, V> {
  if (changes.size === 0) return base;
  const root = base instanceof LayeredMap ? base.root : base;
  const layers = base instanceof LayeredMap ? [...base.layers] : [];
  let added = 0;
  for (const key of changes.keys()) if (!base.has(key)) added++;
  const size = base.size + added;
  let top: ReadonlyMap<K, V> = changes;
  for (;;) {
    const below =
      layers.length > 0 ? (layers[layers.length - 1] as ReadonlyMap<K, V>) : root;
    if (below.size > MERGE_FACTOR * top.size) break;
    if (layers.length === 0) return flatten(root, [top]);
    layers.pop();
    top = flatten(below, [top]);
  }
  layers.push(top);
  return new LayeredMap(root, layers, size);
}
