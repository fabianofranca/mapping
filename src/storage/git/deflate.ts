/** Deflates to a zlib stream (what a loose object holds). Injectable in the writer. */
export type Deflate = (bytes: Uint8Array) => Promise<Uint8Array>;

/** Is the native `CompressionStream` available in this browser? */
export function canDeflate(): boolean {
  return typeof CompressionStream === 'function';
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

/** The default: the native `CompressionStream('deflate')` (the zlib format). */
export const deflate: Deflate = async (bytes) => {
  const stream = new CompressionStream('deflate');
  const writer = stream.writable.getWriter();
  writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => undefined);
  writer.close().catch(() => undefined);
  return drain(stream.readable.getReader());
};
