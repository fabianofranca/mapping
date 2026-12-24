import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { flowGraph, projectIndex, type FlowEnd, type PageFlow } from '../src/model';
import type { DrawingModeInput } from './drawingModeInput';
import type { ImageFormat } from './image/formats';
import { findPage, pageView } from './pages';
import { hasPreview, openPreview, previewedBlock } from './renderPreview';
import { renderPage } from './pageImage';
import { Refs } from './items';
import { findProject, loadProject } from './projects';
import type { ImageResult } from './imageTools';
import type { ImageServer } from './imageServer';
import type { Roots } from './paths';
import { FLOW_KEYS, selectArg, selecting } from './select';

// `get_flow` and `render_page` (stage #4002, E1, decision 34): which screen leads to which on a page, as data and as
// one image, for the project, a batch or an open proposal. Both read; neither writes.

type Json = Record<string, unknown>;

export interface FlowToolDeps {
  readonly roots: Roots;
  readonly images: ImageServer | null;
  readonly respond: (produce: () => Promise<Json>) => Promise<CallToolResult>;
  readonly respondWithImage: (
    produce: () => Promise<ImageResult>,
  ) => Promise<CallToolResult>;
  readonly projectArg: z.ZodTypeAny;
  /** `proposal`, `operations` and `operationsFile`, as `render_container` takes them. */
  readonly previewArgs: Record<string, z.ZodTypeAny>;
  readonly drawingModeArg: z.ZodTypeAny;
  readonly zoomArg: z.ZodTypeAny;
  /** The sentence of `render_container` that says what the preview arguments do. */
  readonly previewNote: string;
}

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

/** The project the call reads: the previewed one (a batch, a proposal), with what it creates, or the one on disk. */
interface SourceArgs {
  readonly project: string;
  readonly proposal?: string | undefined;
  readonly operations?: readonly unknown[] | undefined;
  readonly operationsFile?: string | undefined;
}

interface PageArgs {
  readonly page: string;
  readonly zoom?: number | undefined;
  readonly drawingMode?: DrawingModeInput | undefined;
  readonly labels?: boolean | undefined;
  readonly format?: ImageFormat | undefined;
}

async function sourceOf(roots: Roots, args: SourceArgs) {
  if (hasPreview(args)) {
    const preview = await openPreview(roots, Date.now, args);
    const aliasOf = new Map<string, string>();
    for (const [alias, target] of preview.aliases) {
      if ('id' in target) aliasOf.set(target.id, alias);
    }
    const before = projectIndex(preview.before);
    const existing = new Set<string>([
      ...before.containers.keys(),
      ...before.markings.keys(),
      ...preview.before.arrows.map((a) => a.id),
    ]);
    return {
      refs: preview.refs,
      aliasOf,
      provisional: (id: string) => !existing.has(id),
      source: preview.source,
      preview,
    };
  }
  const loaded = await loadProject(roots, await findProject(roots, args.project));
  return {
    refs: new Refs(loaded),
    aliasOf: new Map<string, string>(),
    provisional: () => false,
    source: undefined,
    preview: undefined,
  };
}

type Source = Awaited<ReturnType<typeof sourceOf>>;

/** `{ ref, alias?, provisional? }` of an item: how a call over a batch or a proposal cites what the batch creates. */
const cite = (from: Source, kind: 'i' | 'm', id: string): Json => {
  const alias = from.aliasOf.get(id);
  return {
    ref: from.refs.ref(kind, id),
    ...(alias === undefined ? {} : { alias }),
    ...(from.provisional(id) ? { provisional: true } : {}),
  };
};

function endView(from: Source, end: FlowEnd): Json {
  return {
    ...cite(from, 'm', end.markingId),
    name: end.markingName,
    container:
      end.containerId === null
        ? null
        : { ...cite(from, 'i', end.containerId), name: end.containerName },
  };
}

function pageView_(from: Source, flow: PageFlow): Json {
  return {
    page: { id: flow.pageId, name: flow.pageName },
    nodes: flow.nodes.map((n) => ({
      kind: n.kind,
      ...cite(from, n.kind === 'container' ? 'i' : 'm', n.id),
      name: n.name,
      rect: n.rect,
    })),
    edges: flow.edges.map((e) => ({
      ...cite(from, 'm', e.id),
      name: e.name,
      from: endView(from, e.from),
      to: endView(from, e.to),
    })),
  };
}

export function registerFlowTools(server: McpServer, deps: FlowToolDeps): void {
  const { roots, respond, respondWithImage } = deps;
  server.registerTool(
    'get_flow',
    {
      description:
        'The flow of a page as data: which screen leads to which. Per page (`pages`, in page order; with `page`, that one), `nodes` (the page\'s containers, each with `ref`, `name` and its rectangle on the canvas, `rect`, in canvas units; and the canvas markings that an arrow starts or ends at, `kind: "marking"`) and `edges` (the page\'s arrows, each with `ref`, `name`, and `from` and `to`: the end marking with its `ref` and `name`, and its `container` as `{ ref, name }`, or `null` for a canvas marking). An arrow with both ends in one container is an edge too: compare the two `container` refs to tell a screen change from a link inside a screen. Read-only; `render_page` draws the same page as one image. ' +
        deps.previewNote +
        ' The nodes and edges the batch creates carry their `alias` and `provisional: true`, and the answer carries `preview`.',
      inputSchema: {
        project: deps.projectArg,
        page: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Only this page (id or name; see `pages` in get_project). Default: every page.',
          ),
        ...deps.previewArgs,
        select: selectArg,
      },
      annotations: READ_ONLY,
    },
    (args) =>
      respond(() =>
        selecting((args as { select?: unknown }).select, FLOW_KEYS, async () => {
          const { page } = args as { page?: string };
          const from = await sourceOf(roots, args as unknown as SourceArgs);
          const chosen =
            page === undefined ? undefined : findPage(from.refs.project, page);
          const pages = flowGraph(from.refs.project, chosen?.id).map((flow) =>
            pageView_(from, flow),
          );
          return {
            ...(chosen === undefined ? {} : { page: pageView(chosen) }),
            pages,
            ...(from.preview === undefined ? {} : previewedBlock(from.preview)),
          };
        }),
      ),
  );

  server.registerTool(
    'render_page',
    {
      description:
        "Draws a whole page as one PNG image: every container of the page at its place on the page's canvas, drawn as render_container draws it, with every arrow of the page (the ones inside a screen and the ones between screens or to a canvas marking) and the container names over the screens (`labels`, default true). The image is fitted under the pixel limit: by default its largest side is 2,048 px; `zoom` (output pixels per canvas unit) sets the scale and a page that would pass the limit fails with `image-too-large`. The answer says the `region` of the canvas the image shows (a canvas point `(x, y)` is at `((x - region.x) * scale, (y - region.y) * scale)`), and for each container its `ref`, `name`, canvas `rect` and place in the image. A page with no container is `invalid-arguments`. `get_flow` gives the same page as data. A mirror container draws composed: its original's file or background and the drawings of the original's markings (not its arrows), then its own markings. " +
        deps.previewNote,
      inputSchema: {
        project: deps.projectArg,
        page: z
          .string()
          .min(1)
          .describe('The page to draw (id or name; see `pages` in get_project).'),
        zoom: deps.zoomArg,
        drawingMode: deps.drawingModeArg,
        labels: z
          .boolean()
          .optional()
          .describe('The container names over the screens (default true).'),
        format: z.enum(['png', 'webp', 'jpeg']).optional().describe('Default png.'),
        ...deps.previewArgs,
      },
      annotations: READ_ONLY,
    },
    (args, extra) =>
      respondWithImage(async () => {
        const { page, zoom, drawingMode, labels, format } = args as unknown as PageArgs;
        const from = await sourceOf(roots, args as unknown as SourceArgs);
        const chosen = findPage(from.refs.project, page);
        const result = await renderPage(
          roots,
          from,
          chosen,
          { zoom, drawingMode, labels, format, signal: extra.signal },
          deps.images,
        );
        const warning = [result.json.warning, from.preview?.warning].filter(
          (w): w is string => typeof w === 'string',
        );
        return {
          ...result,
          json: {
            ...result.json,
            ...(warning.length === 0 ? {} : { warning: warning.join('; ') }),
            ...(from.preview === undefined ? {} : previewedBlock(from.preview)),
          },
        };
      }),
  );
}
