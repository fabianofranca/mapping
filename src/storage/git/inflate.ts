import { GitFormatError } from './errors';

/** Inflates a zlib stream (what a loose object and a pack entry hold). Injectable in the reader. */
export type Inflate = (bytes: Uint8Array) => Promise<Uint8Array>;

/** Is the native `DecompressionStream` available in this browser? */
export function canInflate(): boolean {
  return typeof DecompressionStream === 'function';
}

async function drain(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/** The default: the native `DecompressionStream('deflate')` (the zlib format). */
export const inflate: Inflate = async (bytes) => {
  const stream = new DecompressionStream('deflate');
  const writer = stream.writable.getWriter();
  // The write and the close settle only once the data is read: they run alongside the read, and
  // their errors surface through the readable side.
  writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => undefined);
  writer.close().catch(() => undefined);
  try {
    return await drain(stream.readable.getReader());
  } catch (error) {
    throw new GitFormatError(`Corrupt compressed data: ${(error as Error).message}`);
  }
};
