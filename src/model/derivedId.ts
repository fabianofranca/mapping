// An id made from what the item is made of, for what a library migration creates: running the same migration over the
// same project gives the same ids. Shaped like a UUID (version 8, "custom").

/** 32-bit FNV-1a of `text`, from `basis`. */
function fnv(text: string, basis: number): number {
  let hash = basis >>> 0;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  // A final mix, so texts that differ only at the end spread over every digit.
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
}

const BASES = [0x811c9dc5, 0x01234567, 0x9e3779b9, 0x6c62272e] as const;

export function derivedId(...parts: readonly string[]): string {
  const text = JSON.stringify(parts);
  const hex = BASES.map((basis) => fnv(text, basis).toString(16).padStart(8, '0')).join(
    '',
  );
  const variant = ((parseInt(hex[16] ?? '0', 16) & 3) | 8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20),
  ].join('-');
}
