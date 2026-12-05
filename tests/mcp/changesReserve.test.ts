import { describe, expect, it } from 'vitest';
import {
  firstPageId,
  imageCanvasRect,
  type Project,
  type ProjectContainer,
  type Rect,
} from '../../src/model';
import type { BatchResult } from '../../mcp/batch';
import { withReserved, withoutContainers } from '../../mcp/changes';
import type { ReservedCreation } from '../../mcp/proposalStore';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Stage #3283 (PE2, decisions 6 and 7): how the batch holds the reserve of an open proposal that
// replaces a container (`withReserved`) and what its result says about the stand-in pieces
// (`withoutContainers`). The integration of both is in `planReserve.test.ts`.

const UUID = '734d79b6-5799-496d-87b5-f91f0b214bb3';

const box = (
  id: string,
  rect: Rect,
  extra: Partial<ProjectContainer> = {},
): ProjectContainer => ({
  id,
  name: null,
  file: null,
  width: rect.width,
  height: rect.height,
  placement: { x: rect.x, y: rect.y, scale: 1 },
  parentId: null,
  pageId: '',
  markingColor: null,
  locked: false,
  source: null,
  background: '#FFFFFF',
  ...extra,
});

const empty = projectWithLayer({
  name: 'P',
  now: NOW,
  firstLayer: { id: 'L1', name: 'Layer 1', color: '#D32F2F' },
});
const PAGE = firstPageId(empty);
const rectOf = (c: ProjectContainer) => imageCanvasRect(c, c.placement);
const withContainers = (...containers: ProjectContainer[]): Project => ({
  ...empty,
  containers,
});

const A: Rect = { x: 100, y: 100, width: 100, height: 100 };
const BIG: Rect = { x: 0, y: 0, width: 300, height: 300 };

describe('withReserved (#3283)', () => {
  const creation = (deletes: string[], rect = BIG, id = 'B'): ReservedCreation => ({
    standIn: box(id, rect),
    deletes,
  });

  it('carves the stand-in with the current rectangle of a deleted container the base holds', () => {
    const base = withContainers(box('A', A, { pageId: PAGE }));
    const { start, held } = withReserved(base, [creation(['A'])]);
    expect(held.length).toBeGreaterThan(1);
    expect(held.map((c) => c.id)).toEqual([
      'B',
      ...held.slice(1).map((_, i) => `B~${i + 2}`),
    ]);
    // The stand-in sits on the first page (the creation had none) and the base is kept.
    expect(held.every((c) => c.pageId === PAGE)).toBe(true);
    expect(start.containers).toEqual([...base.containers, ...held]);
    // The same deletion with A elsewhere in the base carves A's current spot, not the old one.
    const moved = withContainers(
      box('A', { x: 200, y: 200, width: 100, height: 100 }, { pageId: PAGE }),
    );
    const heldMoved = withReserved(moved, [creation(['A'])]).held;
    expect(
      heldMoved.map(rectOf).some((r) => r.x < 200 && r.y < 200 && r.x + r.width > 200),
    ).toBe(true);
    expect(
      heldMoved.reduce((sum, c) => sum + rectOf(c).width * rectOf(c).height, 0),
    ).toBe(300 * 300 - 100 * 100);
  });

  it('a deleted container that is gone from the base carves nothing', () => {
    const { held } = withReserved(withContainers(), [creation(['A'])]);
    expect(held.map((c) => [c.id, rectOf(c)])).toEqual([['B', BIG]]);
  });

  it('a creation that is already a container of the base holds nothing', () => {
    const base = withContainers(box('B', A, { pageId: PAGE }));
    const { start, held } = withReserved(base, [creation([])]);
    expect(held).toEqual([]);
    expect(start).toBe(base);
  });

  it('leaves out a stand-in on a page the base does not have', () => {
    const { held } = withReserved(withContainers(), [
      { standIn: box('B', BIG, { pageId: 'new-page' }), deletes: [] },
    ]);
    expect(held).toEqual([]);
  });
});

describe('withoutContainers (#3283)', () => {
  const piece = (id: string) => box(id, A, { pageId: PAGE });
  const resultOf = (
    invariantIssues: string[],
    errors: BatchResult['errors'] = [],
  ): BatchResult =>
    ({
      before: withContainers(piece('B'), piece('B~2'), box('real', A)),
      project: withContainers(piece('B'), piece('B~2'), box('real', A)),
      errors,
      invariantIssues,
    }) as unknown as BatchResult;

  it('removes the stand-ins and names the creation in each invariant issue, once', () => {
    const result = withoutContainers(
      resultOf([
        'images-overlap: B~2',
        'images-overlap: B',
        'images-overlap: real',
        'container-density: B~2',
      ]),
      [piece('B'), piece('B~2')],
    );
    expect(result.project.containers.map((c) => c.id)).toEqual(['real']);
    expect(result.before.containers.map((c) => c.id)).toEqual(['real']);
    expect(result.invariantIssues).toEqual([
      'images-overlap: B',
      'images-overlap: real',
      'container-density: B',
    ]);
  });

  it('names the creation in the text of an error, in an id or in a reference', () => {
    const error = {
      index: 1,
      op: 'update_container',
      code: 'image-overlap',
      message: 'the container would overlap another container on the canvas',
      detail: `overlaps the container mapping://p/i/${UUID.replaceAll('-', '')}~12 and ${UUID}~2`,
      hint: 'no piece here',
    };
    const held = [piece(UUID), piece(`${UUID}~2`), piece(`${UUID}~12`)];
    const [mapped] = withoutContainers(resultOf([], [error]), held).errors;
    expect(mapped).toEqual({
      ...error,
      detail: `overlaps the container mapping://p/i/${UUID.replaceAll('-', '')} and ${UUID}`,
    });
  });

  it('leaves the errors and the issues alone when no piece was held', () => {
    const error = { index: 0, op: 'x', code: 'c', message: 'B~2 stays' };
    const result = withoutContainers(resultOf(['images-overlap: B~2'], [error]), [
      piece('B'),
    ]);
    expect(result.errors).toEqual([error]);
    expect(result.invariantIssues).toEqual(['images-overlap: B~2']);
  });
});
