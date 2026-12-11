import { arrowLook, type ArrowLook } from './arrowLook';
import { arrowPointsSpace, arrowRoute, type ArrowRoute } from './arrows';
import { fromCanvasPoint } from './geometry';
import { memoByProject } from './projectIndex';
import type { ArrowPoint, ArrowStyle, Project } from './types';

// The arrows of one container, ready to draw in its pixels (stage #4306, MV1, decision 6): the MCP drawings and the
// viewer's arrows. Kept apart from `arrows.ts` so the route code does not import the look (and its project readers).

/** An arrow drawn in a container's own pixels (`arrowsOfSpace`). */
export interface SpaceArrow {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly name: string | null;
  readonly style: ArrowStyle;
  /** The route in the container's pixels: anchors, waypoints and the effective sides. */
  readonly route: ArrowRoute;
  readonly look: ArrowLook;
}

const NO_SPACE_ARROWS: readonly SpaceArrow[] = [];

const spaceArrowsOf = memoByProject(
  (p: Project): ReadonlyMap<string, readonly SpaceArrow[]> => {
    const byContainer = new Map<string, SpaceArrow[]>();
    for (const arrow of p.arrows) {
      const { containerId, placement } = arrowPointsSpace(p, arrow);
      if (containerId === null) continue;
      const route = arrowRoute(p, arrow);
      if (route === null) continue;
      const local = (pt: ArrowPoint): ArrowPoint => fromCanvasPoint(placement, pt);
      const spaceArrow: SpaceArrow = {
        id: arrow.id,
        from: arrow.from,
        to: arrow.to,
        name: arrow.name,
        style: arrow.style,
        route: { ...route, points: route.points.map(local) },
        look: arrowLook(p, arrow),
      };
      const list = byContainer.get(containerId);
      if (list) list.push(spaceArrow);
      else byContainer.set(containerId, [spaceArrow]);
    }
    return byContainer;
  },
);

/**
 * The arrows whose points space is the container (`arrowPointsSpace`: both ends in it), in project order, each with
 * its route in the container's pixels, its look and its name. Memoized by project version.
 */
export function arrowsOfSpace(p: Project, containerId: string): readonly SpaceArrow[] {
  return spaceArrowsOf(p).get(containerId) ?? NO_SPACE_ARROWS;
}
