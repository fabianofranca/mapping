import { describe, expect, it } from 'vitest';
import {
  addContainer,
  createArrow,
  createMarking,
  createPage,
  flowGraph,
  type Project,
} from '../../src/model';
import { arrowBase, withArrow } from './arrowFixtures';

// The flow of a page as data (stage #4002, E1, decision 34): its containers and the canvas markings that are arrow
// ends are the nodes, its arrows the edges. Pure: the MCP's `get_flow` and `render_page` read it.
//
//   PG1: A (0,0) 1000×1000, B (2000,0) 500×500 at scale 2 (canvas 1000×1000), C, D, E
//        a1, a3 in A; b1, b2 in B; H on the canvas (400,1300,200,100)
//   arrows: r1 a1→a3 (inside A), r2 a1→b1 (A to B), r3 b1→H (B to a canvas marking)

function flowProject(): Project {
  let p = arrowBase();
  p = withArrow(p, 'r1', 'a1', 'a3');
  p = withArrow(p, 'r2', 'a1', 'b1', { name: 'next' });
  p = withArrow(p, 'r3', 'b1', 'H');
  return p;
}

describe('flowGraph', () => {
  it('has the containers of the page as nodes, with their canvas rectangle', () => {
    const [page] = flowGraph(flowProject());
    const containers = page!.nodes.filter((n) => n.kind === 'container');
    expect(containers.map((n) => n.id)).toEqual(['A', 'B', 'C', 'D', 'E']);
    const b = containers.find((n) => n.id === 'B')!;
    expect(b.rect).toEqual({ x: 2000, y: 0, width: 1000, height: 1000 });
  });

  it('adds the canvas markings that are arrow ends, and only those', () => {
    const [page] = flowGraph(flowProject());
    const markings = page!.nodes.filter((n) => n.kind === 'marking');
    expect(markings.map((n) => n.id)).toEqual(['H']);
    expect(markings[0]!.rect).toEqual({ x: 400, y: 1300, width: 200, height: 100 });
  });

  it('has the arrows of the page as edges, each end with its marking and container', () => {
    const [page] = flowGraph(flowProject());
    expect(page!.edges.map((e) => e.id)).toEqual(['r1', 'r2', 'r3']);
    const r2 = page!.edges.find((e) => e.id === 'r2')!;
    expect(r2.name).toBe('next');
    expect(r2.from).toMatchObject({ markingId: 'a1', containerId: 'A' });
    expect(r2.to).toMatchObject({ markingId: 'b1', containerId: 'B' });
    const r3 = page!.edges.find((e) => e.id === 'r3')!;
    expect(r3.to).toMatchObject({ markingId: 'H', containerId: null });
  });

  it('keeps the pages apart, and a page filter answers one page', () => {
    let p = createPage(flowProject(), { id: 'PG2', name: 'Page 2' });
    p = addContainer(p, {
      id: 'X',
      file: 'images/x.png',
      width: 100,
      height: 100,
      pageId: 'PG2',
    });
    p = createMarking(p, {
      id: 'x1',
      containerId: 'X',
      rect: { x: 0, y: 0, width: 10, height: 10 },
    });
    p = createMarking(p, {
      id: 'x2',
      containerId: 'X',
      rect: { x: 50, y: 50, width: 10, height: 10 },
    });
    p = createArrow(p, { id: 'r9', from: 'x1', to: 'x2' });
    const pages = flowGraph(p);
    expect(pages.map((g) => g.pageId)).toEqual(['PG1', 'PG2']);
    expect(pages[0]!.edges.map((e) => e.id)).not.toContain('r9');
    expect(pages[1]!.edges.map((e) => e.id)).toEqual(['r9']);
    expect(pages[1]!.nodes.map((n) => n.id)).toEqual(['X']);
    expect(flowGraph(p, 'PG2').map((g) => g.pageId)).toEqual(['PG2']);
  });
});
