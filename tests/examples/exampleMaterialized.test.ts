import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sizeDifferences } from '../../src/model';
import { builtinFontBook, measurerFor } from '../../mcp/image/textMeasurer';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { exampleFiles } from '../../scripts/exampleProject.mjs';

// The example project is consistent with the layout (stage #3136, MZ3, decision 24): every materialized marking of
// `examples/full-example` already is the size its materialization gives, measured with the server's text measurer
// (the one that wrote it), so opening it shows no "Size differs from its materialization" item. The folder is copied
// to a temporary directory with its `specs/` (as `npm run build:example` materializes them) and loaded the way the
// MCP server loads a project.

let base = '';
let loaded: LoadedProject;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'example-materialized-'));
  const dir = join(base, 'full-example');
  for (const [path, bytes] of await exampleFiles()) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), bytes);
  }
  const roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'full-example'));
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

const measure = () => measurerFor(loaded.fonts ?? builtinFontBook());

describe('full-example: materialized sizes', () => {
  it('loads the libraries the example uses', () => {
    expect(loaded.catalog.size).toBeGreaterThan(0);
    expect(loaded.project.markings.length).toBeGreaterThan(0);
  });

  it('has no marking whose size differs from its materialization', () => {
    const differing = sizeDifferences(loaded.project, loaded.catalog, measure());
    const named = [...differing.keys()].map((id) => {
      const marking = loaded.project.markings.find((m) => m.id === id);
      return `${marking?.name ?? id} (${id})`;
    });
    expect(named).toEqual([]);
  });

  it('the chips of the Filters Row keep the natural width of their label, in a row with a gap of 8', () => {
    const row = loaded.project.markings.find((m) => m.name === 'Filters');
    if (row === undefined) throw new Error('no Filters Row');
    const chips = loaded.project.markings
      .filter((m) => m.parentId === row.id)
      .sort((a, b) => a.rect.x - b.rect.x);
    expect(chips).toHaveLength(3);
    for (const chip of chips)
      expect(chip.rect.width, chip.name ?? chip.id).toBeGreaterThan(40);
    for (let i = 1; i < chips.length; i += 1) {
      const previous = chips[i - 1]!.rect;
      expect(chips[i]!.rect.x - (previous.x + previous.width)).toBeGreaterThanOrEqual(
        8 - 1,
      );
      expect(chips[i]!.rect.x - (previous.x + previous.width)).toBeLessThanOrEqual(8 + 1);
    }
  });
});
