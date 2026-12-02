// A read-only map made of a base map plus a few changes (stage #3560, phase BL2): the index of a project that differs
// from a recent one by a handful of items reads the recent index through this layer instead of copying it. A chain of
// layers is flattened into one plain map once it is `MAX_LAYERS` deep, so a lookup walks a few maps at most and the copy
// cost (the size of the map) is paid once every `MAX_LAYERS` versions.

/** The most layers a lookup walks before the layered map is flattened into a plain `Map`. */
const MAX_LAYERS = 8;

/**
 * A plain `root` with `layers` of changes on top, oldest first: a key in a layer takes that value (it keeps its place in
 * the iteration order when an earlier layer or the root already has it; a new key comes after the earlier ones). Nothing
 * is ever removed. Immutable.
 */
class LayeredMap<K, V> implements ReadonlyMap<K, V> {
  constructor(
    readonly root: ReadonlyMap<K, V>,
    readonly layers: readonly ReadonlyMap<K, V>[],
    readonly size: number,
  ) {}

  get(key: K): V | undefined {
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const layer = this.layers[i] as ReadonlyMap<K, V>;
      if (layer.has(key)) return layer.get(key);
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

  entries(): MapIterator<[K, V]> {
    return flatten(this.root, this.layers).entries();
  }

  keys(): MapIterator<K> {
    return flatten(this.root, this.layers).keys();
  }

  values(): MapIterator<V> {
    return flatten(this.root, this.layers).values();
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
 * A chain of layers that reaches `MAX_LAYERS` becomes one plain map (the flatten), so the copy cost is paid once every
 * `MAX_LAYERS` versions.
 */
export function layered<K, V>(
  base: ReadonlyMap<K, V>,
  changes: ReadonlyMap<K, V>,
): ReadonlyMap<K, V> {
  if (changes.size === 0) return base;
  const root = base instanceof LayeredMap ? base.root : base;
  const layers = base instanceof LayeredMap ? [...base.layers, changes] : [changes];
  let added = 0;
  for (const key of changes.keys()) if (!base.has(key)) added++;
  if (layers.length >= MAX_LAYERS) return flatten(root, layers);
  return new LayeredMap(root, layers, base.size + added);
}
