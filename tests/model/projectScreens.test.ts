import { describe, expect, it } from 'vitest';
import {
  addContainer,
  createMarking,
  linkVariant,
  projectScreens,
  type Project,
} from '../../src/model';
import { loadScreenLibrary, SCREEN_LIBRARIES } from '../support/screenLibraries';
import { createTreeIn } from '../support/treeHarness';
import { treeSamples } from '../support/treeSamples';

// The project's screens (stage #3591, SP3, decision 18): the containers that hold at least one materialized
// tree, with their counts. Built here with the model's own tree creation, on each shared library.

describe.each(SCREEN_LIBRARIES)('projectScreens on the shared library $id', (lib) => {
  const { catalog, base } = loadScreenLibrary(lib);
  const samples = treeSamples(lib);
  const size = { width: 1280, height: 800 };

  /** I1 and I2 hold a screen (I1 two trees), I3 only an observation marking, I4 nothing. */
  function project(): { p: Project; nodes: number } {
    let p = base;
    for (const id of ['I2', 'I3', 'I4'])
      p = addContainer(p, { id, file: `${id}.png`, ...size });
    p = createTreeIn(catalog, p, {
      container: 'I1',
      at: { x: 0, y: 0 },
      tree: samples.team,
    }).project;
    const second = createTreeIn(catalog, p, {
      container: 'I2',
      at: { x: 0, y: 0 },
      tree: samples.team,
    });
    p = second.project;
    p = createMarking(p, {
      id: 'obs',
      containerId: 'I3',
      rect: { x: 10, y: 10, width: 100, height: 100 },
    });
    return { p, nodes: second.created.length };
  }

  it('lists only the containers with a materialized tree, in the order of the project', () => {
    const { p } = project();
    expect(projectScreens(p).map((s) => s.containerId)).toEqual(['I1', 'I2']);
  });

  it('counts the trees and the members of each tree, and names the type of each root', () => {
    const { p, nodes } = project();
    const [first] = projectScreens(p);
    expect(first).toMatchObject({
      containerId: 'I1',
      trees: 1,
      nodes,
      roots: [samples.team.type],
    });
  });

  it('carries the effective classes of the container', () => {
    const { p } = project();
    const [first] = projectScreens(p);
    expect(first!.effectiveClasses).toEqual(
      lib.id === 'ui' ? { window: 'expanded' } : expect.any(Object),
    );
  });

  it('lists the other containers of the variant group, as `get_project` does', () => {
    const { p } = project();
    const linked = linkVariant(p, 'I1', 'I2');
    const screens = projectScreens(linked);
    expect(screens.map((s) => s.variants)).toEqual([['I2'], ['I1']]);
    expect(projectScreens(p).map((s) => s.variants)).toEqual([[], []]);
  });

  it('with a library id, only the screens with an instance of that library', () => {
    const { p } = project();
    expect(projectScreens(p, { specId: lib.id }).map((s) => s.containerId)).toEqual([
      'I1',
      'I2',
    ]);
    expect(projectScreens(p, { specId: 'nobody' })).toEqual([]);
  });

  it('a project with no tree has no screen', () => {
    expect(projectScreens(base)).toEqual([]);
  });
});
