import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, type Connection } from './workspace';
import {
  BLANK_BACKGROUND,
  BLOCKS,
  CHILD_A,
  CHILD_B,
  IDS,
  IMAGE_FILES,
  IMAGE_SIZE,
  PARENT,
  SOLID,
  codeOf,
  createImageWorkspace,
  decodeBytes,
  distance,
  pixel,
  type ImageWorkspace,
} from './imageFixtures';
import type { Raster } from '../../mcp/image/raster';

// Integration of the image tools: starts `dist-mcp/mapping-mcp.js` over stdio (with the codecs
// WebAssembly embedded) over a project with PNG, JPEG and WebP images generated in the test.

interface MarkingImageData {
  ref: string;
  mode: 'crop' | 'context';
  container: { ref: string; file: string | null; background: string | null };
  format: string;
  width: number;
  height: number;
  scale: number;
  region: Rect;
  padding: number;
  markingInOutput: Rect;
  markingOutline?: { color: string; thickness: number };
  childrenLegend?: { color: string; name: string; ref: string; rect: Rect }[];
  childrenNotOutlined?: number;
  warning?: string;
  url?: string;
  markdown?: string;
}
interface ImageFileData {
  ref: string;
  format: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  scale: number;
  recoded: boolean;
  warning?: string;
  warnings?: Record<string, unknown>[];
  url?: string;
  markdown?: string;
}
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Returned<T> {
  isError: boolean;
  data: T;
  /** The returned image (decoded), if any. */
  raster: Raster | null;
  mimeType: string | null;
  bytes: Uint8Array | null;
}

let ws: ImageWorkspace;
let mcp: Connection;

beforeAll(async () => {
  ws = await createImageWorkspace();
  mcp = await connect([ws.root]);
});

afterAll(async () => {
  await mcp.close();
});

async function call<T>(
  name: string,
  args: Record<string, unknown>,
): Promise<Returned<T>> {
  const result = await mcp.client.callTool({
    name,
    arguments: { project: 'imagens', ...args },
  });
  const content = result.content as (
    { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
  )[];
  const text = content.find((c) => c.type === 'text');
  const image = content.find((c) => c.type === 'image');
  const bytes = image ? new Uint8Array(Buffer.from(image.data, 'base64')) : null;
  return {
    isError: result.isError === true,
    data: JSON.parse(text!.text) as T,
    raster: bytes ? await decodeBytes(bytes) : null,
    mimeType: image?.mimeType ?? null,
    bytes,
  };
}

const markingRef = (image: string, kind: 'parent' | 'childA' | 'childB' = 'parent') =>
  `m/${codeOf(IDS[kind](image))}`;
const imageRef = (image: string) => `i/${codeOf(image)}`;

const crop = (image: string, args: Record<string, unknown> = {}) =>
  call<MarkingImageData>('get_marking_image', { ref: markingRef(image), ...args });

function ok<T>(result: Returned<T>): Returned<T> & { raster: Raster } {
  expect(result.isError, JSON.stringify(result.data)).toBe(false);
  expect(result.raster).not.toBeNull();
  return result as Returned<T> & { raster: Raster };
}

function errorCode(result: Returned<unknown>): string {
  expect(result.isError).toBe(true);
  expect(result.raster).toBeNull();
  return (result.data as { error: { code: string } }).error.code;
}

describe('get_marking_image: crop', () => {
  it("returns only the marking, in the original image's dimensions and colors", async () => {
    const r = ok(await crop(IDS.png));
    expect(r.mimeType).toBe('image/png');
    expect(r.data).toMatchObject({
      mode: 'crop',
      format: 'png',
      width: PARENT.width,
      height: PARENT.height,
      scale: 1,
      region: PARENT,
      padding: 0,
      markingInOutput: { x: 0, y: 0, width: PARENT.width, height: PARENT.height },
    });
    expect(r.data.ref).toMatch(/^mapping:\/\/imagens\/m\/[0-9a-f]{8}$/);
    expect(r.data.container.file).toBe(IMAGE_FILES.png);
    expect(r.data.container.background).toBeNull();
    expect([r.raster.width, r.raster.height]).toEqual([PARENT.width, PARENT.height]);
    // Lossless PNG: the pixel is exactly the original image's, children included (no outline).
    expect(pixel(r.raster, 20, 120)).toEqual([...SOLID.form, 255]);
    expect(pixel(r.raster, CHILD_A.x - PARENT.x + 5, CHILD_A.y - PARENT.y + 5)).toEqual([
      ...SOLID.a,
      255,
    ]);
  });

  it('padding grows the region around it, in original image pixels', async () => {
    const r = ok(await crop(IDS.png, { padding: 20 }));
    expect(r.data.region).toEqual({ x: 80, y: 30, width: 240, height: 190 });
    expect(r.data.padding).toBe(20);
    expect(r.data.markingInOutput).toEqual({ x: 20, y: 20, width: 200, height: 150 });
    expect([r.raster.width, r.raster.height]).toEqual([240, 190]);
    // Inside the margin appears what surrounds it (the gradient), and the marking stays in place.
    const outside = pixel(r.raster, 0, 0);
    expect(
      distance(outside, [
        Math.round((80 / 399) * 255),
        Math.round((30 / 299) * 255),
        128,
      ]),
    ).toBeLessThanOrEqual(1);
    expect(pixel(r.raster, 40, 140)).toEqual([...SOLID.form, 255]);
  });

  it('padding larger than the image is clamped to the edges', async () => {
    const r = ok(await crop(IDS.png, { padding: 4000 }));
    expect(r.data.region).toEqual({ x: 0, y: 0, ...IMAGE_SIZE });
    expect([r.raster.width, r.raster.height]).toEqual([400, 300]);
    expect(r.data.markingInOutput).toEqual(PARENT);
  });

  it('maxSize shrinks the longer side without distortion and without enlarging', async () => {
    const small = ok(await crop(IDS.png, { maxSize: 100 }));
    expect([small.raster.width, small.raster.height]).toEqual([100, 75]);
    expect(small.data.scale).toBeCloseTo(0.5);
    expect(small.data.markingInOutput).toEqual({ x: 0, y: 0, width: 100, height: 75 });
    expect(pixel(small.raster, 10, 60)).toEqual([...SOLID.form, 255]);

    const same = ok(await crop(IDS.png, { maxSize: 4096 }));
    expect([same.raster.width, same.raster.height]).toEqual([200, 150]);
    expect(same.data.scale).toBe(1);
  });

  it('the child marking uses its own rectangle', async () => {
    const r = ok(
      await call<MarkingImageData>('get_marking_image', {
        ref: markingRef(IDS.png, 'childB'),
      }),
    );
    expect([r.raster.width, r.raster.height]).toEqual([CHILD_B.width, CHILD_B.height]);
    expect(r.data.region).toEqual(CHILD_B);
    expect(pixel(r.raster, 30, 25)).toEqual([...SOLID.b, 255]);
  });
});

describe('get_marking_image: context and children', () => {
  it('context returns the whole image with the marking outlined in magenta', async () => {
    const r = ok(await crop(IDS.png, { mode: 'context' }));
    expect([r.raster.width, r.raster.height]).toEqual([400, 300]);
    expect(r.data.region).toEqual({ x: 0, y: 0, ...IMAGE_SIZE });
    expect(r.data.markingInOutput).toEqual(PARENT);
    expect(r.data.markingOutline).toEqual({ color: '#FF00FF', thickness: 2 });
    // The marking's top edge (y = 50 and 51) is magenta; the dark halo stays outside.
    expect(pixel(r.raster, 200, PARENT.y)).toEqual([255, 0, 255, 255]);
    expect(pixel(r.raster, PARENT.x, 120)).toEqual([255, 0, 255, 255]);
    expect(pixel(r.raster, 200, PARENT.y - 1)).toEqual([0, 0, 0, 255]);
    // Outside the outline and inside it, the original image.
    expect(pixel(r.raster, 5, 5).slice(0, 3)).toEqual([
      Math.round((5 / 399) * 255),
      Math.round((5 / 299) * 255),
      128,
    ]);
    expect(pixel(r.raster, 200, 100)).toEqual([...SOLID.form, 255]);
  });

  it('context with maxSize keeps the outline thickness', async () => {
    const r = ok(await crop(IDS.png, { mode: 'context', maxSize: 200 }));
    expect([r.raster.width, r.raster.height]).toEqual([200, 150]);
    expect(r.data.markingInOutput).toEqual({ x: 50, y: 25, width: 100, height: 75 });
    expect(pixel(r.raster, 100, 25)).toEqual([255, 0, 255, 255]);
    expect(pixel(r.raster, 100, 26)).toEqual([255, 0, 255, 255]);
    expect(pixel(r.raster, 100, 30)).toEqual([...SOLID.form, 255]);
  });

  it('outlineChildren outlines the children in different colors and returns the legend', async () => {
    const r = ok(await crop(IDS.png, { outlineChildren: true }));
    const legend = r.data.childrenLegend!;
    expect(legend.map((l) => l.name).sort()).toEqual(['Campo A', 'Campo B']);
    expect(new Set(legend.map((l) => l.color)).size).toBe(2);
    for (const entry of legend) {
      expect(entry.color).toMatch(/^#[0-9A-F]{6}$/);
      expect(entry.ref).toMatch(/^mapping:\/\/imagens\/m\/[0-9a-f]{8}$/);
    }
    const a = legend.find((l) => l.name === 'Campo A')!;
    const b = legend.find((l) => l.name === 'Campo B')!;
    expect(a.rect).toEqual(CHILD_A);
    expect(b.rect).toEqual(CHILD_B);
    // Each child's outline, in the legend color, over the edge of its rectangle (in the crop).
    const rgb = (hex: string) =>
      [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    expect(
      pixel(r.raster, CHILD_A.x - PARENT.x + 20, CHILD_A.y - PARENT.y).slice(0, 3),
    ).toEqual(rgb(a.color));
    expect(
      pixel(r.raster, CHILD_B.x - PARENT.x + 20, CHILD_B.y - PARENT.y).slice(0, 3),
    ).toEqual(rgb(b.color));
    // Far from the edges, the content stays intact.
    expect(pixel(r.raster, CHILD_A.x - PARENT.x + 20, CHILD_A.y - PARENT.y + 20)).toEqual(
      [...SOLID.a, 255],
    );
    // A marking without a children outline carries no legend.
    expect((await crop(IDS.png)).data.childrenLegend).toBeUndefined();
  });

  it('outlineChildren in context mode outlines the marking and its children', async () => {
    const r = ok(await crop(IDS.png, { mode: 'context', outlineChildren: true }));
    const a = r.data.childrenLegend!.find((l) => l.name === 'Campo A')!;
    expect(pixel(r.raster, 200, PARENT.y)).toEqual([255, 0, 255, 255]);
    const rgb = [1, 3, 5].map((i) => Number.parseInt(a.color.slice(i, i + 2), 16));
    expect(pixel(r.raster, CHILD_A.x + 20, CHILD_A.y).slice(0, 3)).toEqual(rgb);
  });

  it('a marking without children returns an empty legend', async () => {
    const r = ok(
      await call<MarkingImageData>('get_marking_image', {
        ref: markingRef(IDS.png, 'childA'),
        outlineChildren: true,
      }),
    );
    expect(r.data.childrenLegend).toEqual([]);
  });
});

describe('formats', () => {
  it('reads and returns JPEG (the default for a JPEG source) with colors close to the originals', async () => {
    const r = ok(await crop(IDS.jpeg));
    expect(r.mimeType).toBe('image/jpeg');
    expect(r.data.format).toBe('jpeg');
    expect([r.raster.width, r.raster.height]).toEqual([PARENT.width, PARENT.height]);
    expect(distance(pixel(r.raster, 20, 120), [...SOLID.form])).toBeLessThanOrEqual(12);
  });

  it('reads WebP and returns PNG by default', async () => {
    const r = ok(await crop(IDS.webp, { padding: 10 }));
    expect(r.mimeType).toBe('image/png');
    expect([r.raster.width, r.raster.height]).toEqual([220, 170]);
    expect(distance(pixel(r.raster, 30, 130), [...SOLID.form])).toBeLessThanOrEqual(12);
  });

  it.each([
    ['webp', 'image/webp'],
    ['jpeg', 'image/jpeg'],
    ['png', 'image/png'],
  ] as const)('format %s changes the output encoding', async (format, mime) => {
    const r = ok(await crop(IDS.png, { format }));
    expect(r.mimeType).toBe(mime);
    expect(r.data.format).toBe(format);
    expect([r.raster.width, r.raster.height]).toEqual([PARENT.width, PARENT.height]);
    expect(distance(pixel(r.raster, 20, 120), [...SOLID.form])).toBeLessThanOrEqual(12);
  });
});

describe('get_container_file', () => {
  it('returns the file as it is when it fits in maxSize', async () => {
    const r = ok(
      await call<ImageFileData>('get_container_file', { ref: imageRef(IDS.png) }),
    );
    expect(r.data).toMatchObject({
      format: 'png',
      width: 400,
      height: 300,
      scale: 1,
      recoded: false,
    });
    expect(r.mimeType).toBe('image/png');
    expect(
      Buffer.from(r.bytes!).equals(readFileSync(join(ws.dir, IMAGE_FILES.png))),
    ).toBe(true);
  });

  it('get_image_file (old) still answers, with a warning, and returns the same as get_container_file', async () => {
    const current = ok(
      await call<ImageFileData>('get_container_file', { ref: imageRef(IDS.png) }),
    );
    expect(current.data.warnings).toBeUndefined();
    const old = ok(
      await call<ImageFileData>('get_image_file', { ref: imageRef(IDS.png) }),
    );
    expect(old.data.warnings).toEqual([
      expect.objectContaining({
        code: 'deprecated-tool',
        tool: 'get_image_file',
        message: expect.stringContaining('get_container_file'),
      }),
    ]);
    expect(old.mimeType).toBe(current.mimeType);
    expect(Buffer.from(old.bytes!).equals(Buffer.from(current.bytes!))).toBe(true);
    expect(old.data).toMatchObject({ format: 'png', width: 400, height: 300 });
  });

  it('shrinks to 1568 px by default, keeping the aspect ratio', async () => {
    const r = ok(
      await call<ImageFileData>('get_container_file', { ref: imageRef(IDS.big) }),
    );
    expect([r.raster.width, r.raster.height]).toEqual([1568, 1045]);
    expect(r.data).toMatchObject({
      width: 1568,
      height: 1045,
      originalWidth: 3000,
      originalHeight: 2000,
      recoded: true,
    });
    expect(r.data.scale).toBeCloseTo(1568 / 3000);
    // The gradient grows from left to right and from top to bottom.
    expect(pixel(r.raster, 0, 0)[0]).toBeLessThan(2);
    expect(pixel(r.raster, 1567, 0)[0]).toBeGreaterThan(253);
    expect(pixel(r.raster, 0, 1044)[1]).toBeGreaterThan(253);
  });

  it('respects maxSize and format', async () => {
    const r = ok(
      await call<ImageFileData>('get_container_file', {
        ref: imageRef(IDS.big),
        maxSize: 500,
        format: 'jpeg',
      }),
    );
    expect(r.mimeType).toBe('image/jpeg');
    expect([r.raster.width, r.raster.height]).toEqual([500, 333]);
  });

  it('changes the format even without shrinking', async () => {
    const r = ok(
      await call<ImageFileData>('get_container_file', {
        ref: imageRef(IDS.webp),
        format: 'png',
      }),
    );
    expect(r.mimeType).toBe('image/png');
    expect(r.data.recoded).toBe(true);
    expect([r.raster.width, r.raster.height]).toEqual([400, 300]);
  });

  it('returns the original JPEG and WebP intact', async () => {
    for (const key of ['jpeg', 'webp'] as const) {
      const r = ok(
        await call<ImageFileData>('get_container_file', { ref: imageRef(IDS[key]) }),
      );
      expect(r.data.recoded).toBe(false);
      expect(
        Buffer.from(r.bytes!).equals(readFileSync(join(ws.dir, IMAGE_FILES[key]))),
      ).toBe(true);
    }
  });
});

describe('problematic files', () => {
  it('missing image', async () => {
    const r = await call('get_container_file', { ref: imageRef(IDS.missing) });
    expect(errorCode(r)).toBe('image-file-missing');
    expect(errorCode(await crop(IDS.missing))).toBe('image-file-missing');
  });

  it('a symbolic link outside the roots is treated as nonexistent', async () => {
    expect(
      errorCode(await call('get_container_file', { ref: imageRef(IDS.escape) })),
    ).toBe('image-file-missing');
  });

  it('a file that is not an image', async () => {
    expect(errorCode(await crop(IDS.text))).toBe('unsupported-image');
  });

  it('a header with too many pixels is refused before decoding', async () => {
    expect(errorCode(await crop(IDS.bomb))).toBe('image-too-large');
  });

  it("a file with dimensions different from the project's: adjusts the coordinates and warns", async () => {
    const r = ok(await crop(IDS.mismatch));
    expect(r.data.warning).toMatch(/200×150.*400×300/);
    expect([r.raster.width, r.raster.height]).toEqual([100, 75]);
    expect(pixel(r.raster, 50, 40)).toEqual([...SOLID.form, 255]);
    const file = ok(
      await call<ImageFileData>('get_container_file', { ref: imageRef(IDS.mismatch) }),
    );
    expect(file.data.warning).toBeDefined();
  });
});

describe('container (no file)', () => {
  it('get_container_file refuses with container-without-file and says to use render_container', async () => {
    const r = await call<{ error: { code: string; message: string } }>(
      'get_container_file',
      {
        ref: imageRef(IDS.bgContainer),
      },
    );
    expect(errorCode(r)).toBe('container-without-file');
    expect(r.data.error.message).toBe(
      'The container has no image file (background color only): use render_container to draw the screen, or get_marking_image for one marking.',
    );
  });

  it("get_marking_image: a plain crop with the background color, at the marking's size", async () => {
    const r = ok(await crop(IDS.bgContainer));
    expect(r.data).toMatchObject({
      mode: 'crop',
      width: PARENT.width,
      height: PARENT.height,
      scale: 1,
      region: PARENT,
      container: { file: null, background: BLANK_BACKGROUND },
    });
    expect(r.data.warning).toBeUndefined();
    const [red, green, blue] = [0x10, 0x60, 0xa0];
    expect(pixel(r.raster, 0, 0)).toEqual([red, green, blue, 255]);
    expect(pixel(r.raster, PARENT.width - 1, PARENT.height - 1)).toEqual([
      red,
      green,
      blue,
      255,
    ]);
  });

  it('get_marking_image in context mode: the whole image with the marking outlined', async () => {
    const r = ok(await crop(IDS.bgContainer, { mode: 'context' }));
    expect(r.data).toMatchObject({ mode: 'context', width: 400, height: 300 });
    expect(pixel(r.raster, 5, 5)).toEqual([0x10, 0x60, 0xa0, 255]);
  });

  it('get_container returns a null file and background, without the bgContainer field', async () => {
    const container = await call<{
      file: string | null;
      bgContainer?: boolean;
      background: string;
      exists: boolean;
    }>('get_container', { ref: imageRef(IDS.bgContainer) });
    expect(container.isError).toBe(false);
    expect(container.data).toMatchObject({
      file: null,
      background: BLANK_BACKGROUND,
      exists: true,
    });
    expect(container.data.bgContainer).toBeUndefined();
  });
});

describe('references and arguments', () => {
  it('accepts the full reference with the readable path', async () => {
    const first = ok(await crop(IDS.png));
    const r = ok(
      await call<MarkingImageData>('get_marking_image', {
        ref: first.data.ref,
        project: undefined,
      }),
    );
    expect(r.data.ref).toBe(first.data.ref);
  });

  it('refuses a reference of the wrong kind', async () => {
    expect(
      errorCode(await call('get_container_file', { ref: markingRef(IDS.png) })),
    ).toBe('wrong-kind');
    expect(errorCode(await call('get_marking_image', { ref: imageRef(IDS.png) }))).toBe(
      'wrong-kind',
    );
  });

  it('validates the arguments', async () => {
    for (const args of [
      { maxSize: 10 },
      { maxSize: 100_000 },
      { padding: -1 },
      { mode: 'x' },
      { format: 'gif' },
    ]) {
      const r = await mcp.client.callTool({
        name: 'get_marking_image',
        arguments: { project: 'imagens', ref: markingRef(IDS.png), ...args },
      });
      expect(r.isError, JSON.stringify(args)).toBe(true);
    }
  });

  it('lists the two tools', async () => {
    const { tools } = await mcp.client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain('get_marking_image');
    expect(names).toContain('get_container_file');
    expect(names).toContain('get_image_file');
    expect(BLOCKS.length).toBe(3);
  });
});

describe('single file', () => {
  it('works copied to a folder without node_modules, with Node alone', async () => {
    const tools = mkdtempSync(join(tmpdir(), 'mapping-mcp-tools-'));
    copyFileSync(resolve('dist-mcp/mapping-mcp.js'), join(tools, 'mapping-mcp.js'));
    // As in tools/ of a "type": "module" repository.
    writeFileSync(join(tools, 'package.json'), '{ "type": "commonjs" }\n');
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(tools, 'mapping-mcp.js'), '--root', ws.root],
      cwd: tools,
      stderr: 'pipe',
    });
    const client = new Client({ name: 'teste', version: '0' });
    await client.connect(transport);
    try {
      for (const image of [IDS.png, IDS.jpeg, IDS.webp]) {
        const result = await client.callTool({
          name: 'get_marking_image',
          arguments: { project: 'imagens', ref: markingRef(image), format: 'webp' },
        });
        expect(result.isError).not.toBe(true);
        const content = result.content as { type: string; mimeType?: string }[];
        expect(content.map((c) => c.type)).toEqual(['text', 'image']);
        expect(content[1]!.mimeType).toBe('image/webp');
      }
    } finally {
      await client.close();
    }
  });
});

describe('url: local HTTP image server', () => {
  const URL_FORMAT =
    /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/[0-9a-f]{32}\.(png|jpg|webp)$/;

  async function fetched(url: string) {
    const response = await fetch(url);
    return {
      status: response.status,
      type: response.headers.get('content-type'),
      bytes: new Uint8Array(await response.arrayBuffer()),
    };
  }

  it('get_marking_image returns a url and markdown that deliver the same bytes', async () => {
    const r = ok(await crop(IDS.png));
    const url = r.data.url!;
    expect(url).toMatch(URL_FORMAT);
    expect(url.endsWith('.png')).toBe(true);
    expect(r.data.markdown).toBe(`![Formulário](${url})`);
    const got = await fetched(url);
    expect(got.status).toBe(200);
    expect(got.type).toBe(r.mimeType);
    expect(Buffer.from(got.bytes).equals(Buffer.from(r.bytes!))).toBe(true);
  });

  it('the extension follows the returned format', async () => {
    const j = ok(await crop(IDS.png, { format: 'jpeg' }));
    expect(j.data.url!.endsWith('.jpg')).toBe(true);
    const w = ok(await crop(IDS.png, { format: 'webp' }));
    expect(w.data.url!.endsWith('.webp')).toBe(true);
    expect((await fetched(w.data.url!)).type).toBe('image/webp');
  });

  it('get_container_file returns a url and markdown with the file name', async () => {
    const r = ok(
      await call<ImageFileData>('get_container_file', { ref: imageRef(IDS.png) }),
    );
    expect(r.data.url).toMatch(URL_FORMAT);
    expect(r.data.markdown).toBe(`![${IMAGE_FILES.png}](${r.data.url})`);
    const got = await fetched(r.data.url!);
    expect(got.type).toBe(r.mimeType);
    expect(Buffer.from(got.bytes).equals(Buffer.from(r.bytes!))).toBe(true);
  });

  it('the container has a url too', async () => {
    const r = ok(await crop(IDS.bgContainer));
    expect(r.data.url).toMatch(URL_FORMAT);
    const got = await fetched(r.data.url!);
    expect(Buffer.from(got.bytes).equals(Buffer.from(r.bytes!))).toBe(true);
  });

  it('--no-http: no url or markdown', async () => {
    const off = await connect([ws.root], { args: ['--no-http'] });
    try {
      const result = await off.client.callTool({
        name: 'get_marking_image',
        arguments: { project: 'imagens', ref: markingRef(IDS.png) },
      });
      const content = result.content as { type: string; text?: string }[];
      expect(result.isError).not.toBe(true);
      expect(content.some((c) => c.type === 'image')).toBe(true);
      const data = JSON.parse(content.find((c) => c.type === 'text')!.text!) as Record<
        string,
        unknown
      >;
      expect(data.url).toBeUndefined();
      expect(data.markdown).toBeUndefined();
    } finally {
      await off.close();
    }
  });
});
