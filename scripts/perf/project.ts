// Project for `npm run perf:canvas`: the same recipe as the "whole project in view" scenario of the tests
// (tests/model/scenarioProject.ts), with background containers without a file, so the app opens the folder without
// images. Bundled by esbuild into `scripts/perf/canvas.mjs`.
import {
  createArrow,
  createPage,
  moveRootsToPage,
  serialize,
  type Project,
} from '../../src/model';
import { duplicateItems } from '../../src/model/pasteItems';
import { material3Files, scenarioProject } from '../../tests/model/scenarioProject';

export interface PerfOptions {
  /** Number of arrows (default: half the markings). */
  readonly arrows?: number;
  /** Adds the `M3_SCREEN` screen to each container. */
  readonly components?: boolean;
  /** How many screens are duplicated beside their originals (default 0; `--copias`). */
  readonly copies?: number;
}

/**
 * The first `copies` containers, each duplicated beside its original with its markings and annotations:
 * the states of a screen made as copies today, what mirror containers are measured against (stage #5513).
 */
function withCopies(project: Project, copies: number): Project {
  let next = project;
  let id = 0;
  const ids = { newId: () => `copy-${id++}` };
  for (const container of project.containers.slice(0, copies)) {
    next = duplicateItems(
      next,
      [{ kind: 'i', id: container.id }],
      ids,
      new Map(),
    ).project;
  }
  return next;
}

export function perfProject(size: number, options: PerfOptions = {}): Project {
  const { copies = 0, ...scenario } = options;
  return withCopies(scenarioProject({ size, backgrounds: true, ...scenario }), copies);
}

/** The project's `mapping.json`, with the revision 1 that the app expects from an already saved file. */
export function perfMappingJson(size: number, options: PerfOptions = {}): string {
  return serialize({ ...perfProject(size, options), revision: 1 });
}

/** Material 3 library files (`specs/material3/...`), in base64, to be written to the folder. */
export function perfLibraryFiles(): { path: string; base64: string }[] {
  return material3Files().map((f) => ({
    path: f.path,
    base64: Buffer.from(f.bytes).toString('base64'),
  }));
}

/** Pages of `perfAppProject` and containers per page (100 containers on 5 pages). */
const APP_PAGES = 5;
const APP_ARROWS_PER_CONTAINER = 20;

/**
 * Project for `npm run perf:app` (stage #4083): the 14 MB case of the measurement. 10,000 recipe markings in 100
 * containers (backgrounds, no files), the Material 3 screen in each, 5 pages of 20 containers and 20 arrows inside each
 * container (2,000 in all, none crossing containers, so none crossing pages).
 */
export function perfAppProject(copies = 0): Project {
  let project = scenarioProject({
    size: 10000,
    backgrounds: true,
    components: true,
    arrows: 0,
  });
  const containerIds = project.containers.map((c) => c.id);
  const perPage = Math.ceil(containerIds.length / APP_PAGES);
  for (let page = 1; page < APP_PAGES; page++) {
    project = createPage(project, { id: `PG${page + 1}`, name: `Page ${page + 1}` });
    project = moveRootsToPage(
      project,
      containerIds.slice(page * perPage, (page + 1) * perPage),
      `PG${page + 1}`,
    );
  }
  for (const [i, container] of containerIds.entries()) {
    const roots = project.markings.filter(
      (m) => m.containerId === container && m.parentId === null && m.id.startsWith('M'),
    );
    for (let a = 0; a < APP_ARROWS_PER_CONTAINER && roots.length > 3; a++) {
      const from = roots[a % roots.length];
      const to = roots[(a + 3) % roots.length];
      if (from && to) {
        project = createArrow(project, { id: `AR${i}-${a}`, from: from.id, to: to.id });
      }
    }
  }
  return withCopies(project, copies);
}

/** `perfAppProject`'s `mapping.json`, with the revision 1 of an already saved file. */
export function perfAppMappingJson(copies = 0): string {
  return serialize({ ...perfAppProject(copies), revision: 1 });
}
