// Marks the names inside an error message, so that the text copied from Settings › About can take
// them out (`utils/problemText`, decision 39 of stage #5758). Pure.

/** A name between double quotes, its own double quotes turned single so the pair stays whole. */
export const quotedName = (name: string): string => `"${name.replace(/["“”]/g, "'")}"`;

/** What `withoutNames` follows inside a path: parentheses in pairs and apostrophes in a word. */
const FOLLOWED = /\([^()\n]*\)|(?<=\p{L})'(?=\p{L})/gu;
/** Punctuation that ends a path for `withoutNames`. */
const ENDS_PATH = /[:;,=()[\]{}|<>"'“”\n]/;

/** A path for a message: quoted only when its punctuation would cut it short. */
export const messagePath = (path: string): string =>
  ENDS_PATH.test(path.replace(FOLLOWED, '')) ? quotedName(path) : path;
