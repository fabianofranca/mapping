import { signal } from '@preact/signals';
import { cleanup, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTES_FILES } from '../../../libraries/notes';
import {
  addTypedAnnotation,
  applyStyle,
  approximateMeasurer,
  buildCatalog,
  createDrawingCache,
  createMarking,
  createStyle,
  createTag,
  findEntry,
  stampAuthorship,
  type FrameNode,
  type PeopleLookup,
  type Project,
} from '../../../src/model';
import { createScratchProject } from '../../../src/store/scratchProject';
import { Playground } from '../../../src/ui/catalog/Playground';
import { drawScene, playgroundScene } from '../../../src/ui/catalog/playgroundScene';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import { notesCatalog, notesProject } from '../../model/notesFixtures';

// D1 of #5789 (decision 47): a note in the Playground draws the scene the canvas draws.

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const catalog = buildCatalog(
  [...NOTES_FILES].map(([path, text]) => ({ path, text })),
  { proofs: false },
);
const entry = findEntry(catalog, 'note')!;
const NOW = '2026-01-02T03:04:05.000Z';
const AUTHOR = { name: 'Ada', email: 'ada@example.com' };
const TYPE = { specId: 'notes', typeId: 'note' };
const SIZE = entry.component!.size;
const people: PeopleLookup = new Map([['bob@example.com', 'Bob Stone']]);

const VALUES = {
  title: 'Hello @[bob@example.com]',
  text: 'A **bold** note',
  tags: ['T1'],
  rows: [{ _id: 'R1', key: 'id', value: '12' }],
  card: 'light',
};

function openProject(mode?: string): Project {
  let p = notesProject();
  p = createTag(p, { id: 'T1', set: 'topics', name: 'Alpha' });
  p = createStyle(p, { id: 'S1', type: TYPE, name: 'Info', values: {} });
  return mode === undefined ? p : { ...p, drawingMode: { mode } };
}

/** The canvas's scene of a loose note with the same values, author, size and (when given) style. */
function canvasScene(open: Project, style?: string): FrameNode {
  let p = createMarking(open, {
    id: 'N1',
    containerId: null,
    rect: { x: 0, y: 0, ...SIZE },
    floating: true,
  });
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'N1',
    layerId: 'LN',
    type: TYPE,
  });
  p = {
    ...p,
    annotations: p.annotations.map((a) => ({
      ...a,
      values: { ...a.values, ...entry.previewValues, ...VALUES } as never,
    })),
  };
  if (style !== undefined) p = applyStyle(p, 'A1', style, { newId: () => 'x' });
  p = stampAuthorship(open, p, AUTHOR, NOW);
  const drawings = createDrawingCache()(
    p,
    notesCatalog(),
    approximateMeasurer,
    0,
    undefined,
    undefined,
    people,
    true,
  );
  return drawings.get('N1')!.root;
}

/** The scene without node ids, which carry the marking's. */
const normalized = (root: unknown): string =>
  JSON.stringify(root, (key, value: unknown) => (key === 'id' ? undefined : value));

const PREVIEW = {
  ...entry,
  previewValues: { ...entry.previewValues, ...VALUES } as never,
};

async function playgroundRoot(open: Project, mode?: string): Promise<FrameNode> {
  const roots: FrameNode[] = [];
  const renderer = createCatalogRenderer(approximateMeasurer, (root) => {
    roots.push(root);
    return 'data:image/png;base64,x';
  });
  render(
    <Playground
      catalog={catalog}
      entry={PREVIEW}
      renderer={renderer}
      specId="notes"
      project={open}
      people={signal(people)}
      author={() => AUTHOR}
      {...(mode === undefined ? {} : { mode: { mode } })}
    />,
  );
  await waitFor(() => expect(roots.length).toBeGreaterThan(0));
  return roots.at(-1)!;
}

describe('Playground drawing', () => {
  for (const mode of [undefined, 'dark']) {
    const named = `${mode ?? 'default'} mode`;

    it(`the Playground draws the note as the canvas does (${named})`, async () => {
      const open = openProject(mode);
      const text = normalized(await playgroundRoot(open, mode));
      expect(text).toContain('@Bob Stone');
      expect(text).toContain('Alpha');
      expect(text).toContain('Ada');
      expect(text).toBe(normalized(canvasScene(open)));
    });

    it(`a style tried on the scratch draws as on the canvas (${named})`, () => {
      const open = openProject(mode);
      const scratch = createScratchProject({
        spec: catalog.spec!,
        entry: PREVIEW,
        open,
        author: () => AUTHOR,
      });
      scratch.actions.applyStyle(scratch.annotationId, 'S1');
      const scene = playgroundScene(
        scratch.project.value,
        scratch.annotationId,
        PREVIEW,
        { people, ...(mode === undefined ? {} : { mode: { mode } }) },
      )!;
      const drawn = drawScene(scene, approximateMeasurer, SIZE);
      const text = normalized(drawn?.root);
      expect(text).toContain('Info');
      expect(text).toBe(normalized(canvasScene(open, 'S1')));
    });
  }
});

describe('Playground size', () => {
  it('goes to 4 times the component size (a note: 960 x 480)', () => {
    const view = render(
      <Playground
        catalog={catalog}
        entry={entry}
        renderer={createCatalogRenderer(approximateMeasurer, () => 'data:,')}
        specId="notes"
      />,
    );
    const inputs = view.container.querySelectorAll('input[type="number"]');
    expect([...inputs].map((input) => input.getAttribute('max'))).toContain('960');
    expect([...inputs].map((input) => input.getAttribute('max'))).toContain('480');
  });
});
