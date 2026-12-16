import { imageCanvasRect } from './geometry';
import { projectIndex } from './projectIndex';
import type { Project, Rect } from './types';

// The flow of a page as data (stage #4002, E1, decision 34): who leads to whom. The nodes are the page's containers
// and the canvas markings that are arrow ends; the edges are its arrows. Pure and read-only: the MCP's `get_flow` and
// `render_page` read it, and nothing here chooses a layout or a strategy.

/** A node of the flow: a container of the page, or a canvas marking that an arrow starts or ends at. */
export interface FlowNode {
  readonly kind: 'container' | 'marking';
  readonly id: string;
  readonly name: string | null;
  /** The rectangle on the page's canvas, in canvas units. */
  readonly rect: Rect;
}

/** One end of an arrow: its marking and the container the marking is in (`null`: a canvas marking). */
export interface FlowEnd {
  readonly markingId: string;
  readonly markingName: string | null;
  readonly containerId: string | null;
  readonly containerName: string | null;
}

/** An arrow of the page. */
export interface FlowEdge {
  readonly id: string;
  readonly name: string | null;
  readonly from: FlowEnd;
  readonly to: FlowEnd;
}

/** The flow of one page. */
export interface PageFlow {
  readonly pageId: string;
  readonly pageName: string;
  readonly nodes: readonly FlowNode[];
  readonly edges: readonly FlowEdge[];
}

/** The flow of every page, in page order; with `pageId`, only that page (an unknown id gives no page). */
export function flowGraph(p: Project, pageId?: string): PageFlow[] {
  const index = projectIndex(p);
  const endOf = (markingId: string): FlowEnd => {
    const marking = index.markings.get(markingId);
    const container =
      marking?.containerId == null
        ? undefined
        : index.containers.get(marking.containerId);
    return {
      markingId,
      markingName: marking?.name ?? null,
      containerId: container?.id ?? null,
      containerName: container?.name ?? null,
    };
  };
  return p.pages
    .filter((page) => pageId === undefined || page.id === pageId)
    .map((page) => {
      const edges = p.arrows
        .filter((a) => index.pageOf.get(a.id) === page.id)
        .map((a) => ({ id: a.id, name: a.name, from: endOf(a.from), to: endOf(a.to) }));
      const containers: FlowNode[] = p.containers
        .filter((c) => c.pageId === page.id)
        .map((c) => ({
          kind: 'container',
          id: c.id,
          name: c.name,
          rect: imageCanvasRect(c, c.placement),
        }));
      const ends = new Set(edges.flatMap((e) => [e.from.markingId, e.to.markingId]));
      const markings: FlowNode[] = p.markings
        .filter((m) => m.containerId === null && ends.has(m.id))
        .map((m) => ({ kind: 'marking', id: m.id, name: m.name, rect: m.rect }));
      return {
        pageId: page.id,
        pageName: page.name,
        nodes: [...containers, ...markings],
        edges,
      };
    });
}
