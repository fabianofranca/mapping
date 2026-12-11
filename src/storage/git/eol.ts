// What `git add` does to a working file's bytes before it hashes them, for line endings (git's
// `convert_to_git`, `crlf_to_git`): `core.autocrlf` and the `text`, `eol` and legacy `crlf`
// attributes turn CRLF into LF. A case the app cannot reproduce exactly is refused (`line-endings`):
// `core.safecrlf=true` on a file that would be converted, and the `ident` attribute. `filter` and
// `working-tree-encoding` are refused by `refusedAttribute`. Pure: bytes in, bytes out.
import type { AttrValue, PathAttributes } from './attributes';

export interface EolConfig {
  readonly autocrlf: 'true' | 'input' | 'false';
  readonly safecrlf: 'true' | 'warn' | 'false';
}

export const NO_EOL_CONFIG: EolConfig = { autocrlf: 'false', safecrlf: 'warn' };

/** How the bytes are treated when staged: not at all, always as text, or only when they look like text. */
export type EolAction = 'binary' | 'text' | 'auto';

const CR = 13;
const LF = 10;

function fromAttribute(value: AttrValue): EolAction | 'undefined' {
  if (value === true) return 'text';
  if (value === false) return 'binary';
  if (value === 'input') return 'text';
  if (value === 'auto') return 'auto';
  return 'undefined';
}

/** git's `convert_attrs`, for the staging direction (the checkout's CRLF target does not matter). */
export function eolActionFor(attrs: PathAttributes, config: EolConfig): EolAction {
  let action = fromAttribute(attrs.text);
  if (action === 'undefined') action = fromAttribute(attrs.crlf);
  if (action === 'binary') return 'binary';
  if (action === 'undefined') {
    if (attrs.eol === 'lf' || attrs.eol === 'crlf') return 'text';
    return config.autocrlf === 'false' ? 'binary' : 'auto';
  }
  return action;
}

interface Stats {
  crlf: number;
  lonecr: number;
  nul: number;
  printable: number;
  nonprintable: number;
}

/** git's `gather_stats`. */
function gather(bytes: Uint8Array): Stats {
  const stats: Stats = { crlf: 0, lonecr: 0, nul: 0, printable: 0, nonprintable: 0 };
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i] ?? 0;
    if (c === CR) {
      if (bytes[i + 1] === LF) {
        stats.crlf++;
        i++;
      } else stats.lonecr++;
    } else if (c === LF) continue;
    else if (c === 127) stats.nonprintable++;
    else if (c < 32) countControl(stats, c);
    else stats.printable++;
  }
  // A trailing DOS EOF (^Z) is not counted as non-text, as git's `gather_stats` does.
  if (bytes.length > 0 && bytes[bytes.length - 1] === 0x1a) stats.nonprintable--;
  return stats;
}

function countControl(stats: Stats, c: number): void {
  // BS, HT, ESC and FF count as printable.
  if (c === 8 || c === 9 || c === 27 || c === 12) stats.printable++;
  else {
    if (c === 0) stats.nul++;
    stats.nonprintable++;
  }
}

/** git's `convert_is_binary`. */
const isBinary = (stats: Stats): boolean =>
  stats.lonecr > 0 || stats.nul > 0 || stats.printable >> 7 < stats.nonprintable;

function toLf(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  let n = 0;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i] ?? 0;
    if (c === CR && bytes[i + 1] === LF) continue;
    out[n++] = c;
  }
  return out.subarray(0, n);
}

export interface EolInput {
  readonly bytes: Uint8Array;
  readonly action: EolAction;
  readonly config: EolConfig;
  /** The blob the index holds for the path, when the action is `auto` (git keeps a CRLF index blob as it is). */
  readonly indexBlob?: Uint8Array | null | undefined;
}

export type EolResult =
  { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false };

/** The bytes `git add` would store: `ok: false` for a conversion `core.safecrlf=true` would check. */
export function convertToGit(input: EolInput): EolResult {
  const { bytes, action, config } = input;
  if (action === 'binary' || bytes.length === 0) return { ok: true, bytes };
  const stats = gather(bytes);
  if (action === 'auto') {
    if (isBinary(stats)) return { ok: true, bytes };
    if (input.indexBlob && keepsCrlf(input.indexBlob)) return { ok: true, bytes };
  }
  if (stats.crlf === 0) return { ok: true, bytes };
  if (config.safecrlf === 'true') return { ok: false };
  return { ok: true, bytes: toLf(bytes) };
}

/** git's `has_crlf_in_index`: the stored blob is text and already holds a CRLF. */
function keepsCrlf(blob: Uint8Array): boolean {
  if (!blob.includes(CR)) return false;
  const stats = gather(blob);
  return !isBinary(stats) && stats.crlf > 0;
}
