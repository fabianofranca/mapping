import { memoByProject, projectIndex, typeKey, type ProjectIndex } from './projectIndex';
import type { ArrowEndLook, ArrowLine, SpecArrows } from './specArrows';
import type { Arrow, Project } from './types';

// The look of an arrow (stage #4150, RN3; decision 15): the `arrows` of the type of the first annotation, in project
// order, of the arrow's `from` marking that declares it; else the same for its `to` marking; else today's look (a
// solid line with a head). A missing key keeps today's value. Pure model data: the canvas draws it, the project does
// not store it. No browser APIs: reusable by the MCP server.

/** How an arrow is drawn: the body's stroke and what the `to` end draws. */
export interface ArrowLook {
  readonly line: ArrowLine;
  readonly end: ArrowEndLook;
}

/** One object per look, so a look is compared by identity (the canvas caches by it). */
const LOOKS = new Map<string, ArrowLook>();

function lookOf(line: ArrowLine, end: ArrowEndLook): ArrowLook {
  const key = `${line}:${end}`;
  let look = LOOKS.get(key);
  if (look === undefined) {
    look = Object.freeze({ line, end });
    LOOKS.set(key, look);
  }
  return look;
}

/** Today's look: a solid line with an arrow head. */
export const DEFAULT_ARROW_LOOK: ArrowLook = lookOf('solid', 'arrow');

/** The `arrows` of the first annotation of the marking whose type declares it. */
function declaredOn(index: ProjectIndex, markingId: string): SpecArrows | undefined {
  for (const annotation of index.annotationsByMarking.get(markingId) ?? []) {
    if (annotation.type === null) continue;
    const type = index.types.get(typeKey(annotation.type.specId, annotation.type.typeId));
    if (type?.type.arrows !== undefined) return type.type.arrows;
  }
  return undefined;
}

const NO_LOOKS: ReadonlyMap<string, ArrowLook> = new Map();

/** The arrows that declare a look other than today's, by id; a project whose types declare none costs one pass. */
const looksOf = memoByProject((p: Project): ReadonlyMap<string, ArrowLook> => {
  if (p.arrows.length === 0) return NO_LOOKS;
  const index = projectIndex(p);
  let declares = false;
  for (const { type } of index.types.values()) {
    if (type.arrows !== undefined) {
      declares = true;
      break;
    }
  }
  if (!declares) return NO_LOOKS;
  const looks = new Map<string, ArrowLook>();
  for (const arrow of p.arrows) {
    const arrows = declaredOn(index, arrow.from) ?? declaredOn(index, arrow.to);
    if (arrows !== undefined) {
      looks.set(arrow.id, lookOf(arrows.line ?? 'solid', arrows.end ?? 'arrow'));
    }
  }
  return looks;
});

/** The look of `arrow` in the project (memoized by project version). */
export function arrowLook(p: Project, arrow: Arrow): ArrowLook {
  return looksOf(p).get(arrow.id) ?? DEFAULT_ARROW_LOOK;
}
