import { runBatch } from '../../mcp/batch';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject } from '../../mcp/projects';
import { readSpecInput } from '../../mcp/library';
import { NOW } from '../model/fixtures';

export interface CreatedRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The rectangle each operation's marking has in the project the batch ends with (laid out), by operation index. The
 * plan line of a marking created inside a component's slot cites only its size (stage #3596, decision 5): the
 * position is read from the result, as `get_marking` would show it once the plan is applied.
 */
export async function createdRects(
  root: string,
  project: string,
  operations: readonly unknown[],
): Promise<ReadonlyMap<number, CreatedRect>> {
  const roots = new Roots([root]);
  const loaded = await loadProject(roots, await findProject(roots, project));
  const result = await runBatch(loaded, operations as Operation[], {
    readSource: () => Promise.reject(new Error('no files')),
    readSpecInput: (path) => readSpecInput(roots, path),
    takenImageFiles: new Set<string>(),
    now: () => new Date(NOW),
  });
  if (result.errors.length > 0) throw new Error(JSON.stringify(result.errors));
  const rects = new Map<number, CreatedRect>();
  for (const item of result.created) {
    if (item.kind !== 'm' || rects.has(item.index)) continue;
    const marking = result.project.markings.find((m) => m.id === item.id);
    if (marking !== undefined) rects.set(item.index, marking.rect);
  }
  return rects;
}

/** `[x, y, width, height]` of the marking operation `index` created. */
export function rectOfOp(
  rects: ReadonlyMap<number, CreatedRect>,
  index: number,
): number[] {
  const rect = rects.get(index);
  if (rect === undefined) throw new Error(`operation ${index} created no marking`);
  return [rect.x, rect.y, rect.width, rect.height];
}
