import { bytesToHex } from './objects';
import type { GitObjectType } from './objects';

/** SHA-1 of the bytes. Injectable, like `Inflate`; the default is the native `crypto.subtle`. */
export type Sha1 = (bytes: Uint8Array) => Promise<Uint8Array>;

/** The default: `crypto.subtle.digest('SHA-1')` (no library, no network). */
export const sha1: Sha1 = async (bytes) =>
  new Uint8Array(await crypto.subtle.digest('SHA-1', bytes as Uint8Array<ArrayBuffer>));

const encoder = new TextEncoder();

/** `<type> <size>\0<content>`: what git hashes and, deflated, stores as a loose object. */
export function objectBytes(type: GitObjectType, content: Uint8Array): Uint8Array {
  const header = encoder.encode(`${type} ${content.length}\0`);
  const out = new Uint8Array(header.length + content.length);
  out.set(header, 0);
  out.set(content, header.length);
  return out;
}

/** The object id git gives `content` as `type` (what `git hash-object -t <type>` prints). */
export async function hashObject(
  type: GitObjectType,
  content: Uint8Array,
  digest: Sha1 = sha1,
): Promise<string> {
  return bytesToHex(await digest(objectBytes(type, content)));
}
