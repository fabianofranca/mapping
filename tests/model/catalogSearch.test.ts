import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildCatalog,
  searchCatalog,
  searchComponents,
  type Catalog,
  type SearchLibrary,
} from '../../src/model';
import type { LibraryFile } from '../../src/model/library';
import { catalogSearchLibrary } from '../../src/model/catalogSearch';
import { files as m3Files } from '../support/material3Library';
import { SCREEN_LIBRARIES, libraryFiles } from '../support/screenLibraries';

// The search of a Catalog (stage #3658, B2, decisions 24 and 26): the Catalog ranks the types the way
// `search_components` does over the same library, falls back to the filter when nothing ranks, and reads
// the library's own text whatever language it is written in.

const ui = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;
const uiFiles = libraryFiles(ui);
const uiCatalog = buildCatalog(uiFiles, { proofs: false });

function typeIds(catalog: Catalog, query: string): string[] {
  const answer = searchCatalog(catalog, query);
  return answer.mode === 'ranked' ? answer.matches.map((m) => m.typeId) : [];
}

describe('searchCatalog on the ui fixture', () => {
  it('ranks the types as the component search ranks them over the same library', () => {
    const library = catalogSearchLibrary(uiCatalog) as SearchLibrary;
    const total = uiCatalog.layers.reduce((n, l) => n + l.entries.length, 0);
    for (const query of ['main action', 'secondary action', 'a toggle for a setting']) {
      const expected = searchComponents([library], { query, limit: total }).matches;
      const answer = searchCatalog(uiCatalog, query);
      expect(answer.mode).toBe('ranked');
      if (answer.mode !== 'ranked') continue;
      expect(answer.matches.map((m) => `ui/${m.typeId}`)).toEqual(
        expected.map((m) => m.type),
      );
      expect(answer.matches[0]!.why).toEqual(expected[0]!.why[0]);
    }
  });

  it('lists every match, not only the first five', () => {
    expect(typeIds(uiCatalog, 'action').length).toBeGreaterThan(0);
    const library = catalogSearchLibrary(uiCatalog) as SearchLibrary;
    const all = searchComponents([library], { query: 'a', limit: 100 }).matches.length;
    expect(typeIds(uiCatalog, 'a').length).toBe(all);
  });

  it('is `none` for an empty question and `filter` when nothing ranks', () => {
    expect(searchCatalog(uiCatalog, '')).toEqual({ mode: 'none' });
    expect(searchCatalog(uiCatalog, '   ')).toEqual({ mode: 'none' });
    expect(searchCatalog(uiCatalog, 'zzzzqqq')).toEqual({ mode: 'filter' });
  });

  it('builds the search library once per catalog', () => {
    expect(catalogSearchLibrary(uiCatalog)).toBe(catalogSearchLibrary(uiCatalog));
  });

  it('is `filter` for a catalog with no specialization', () => {
    const empty = buildCatalog([]);
    expect(searchCatalog(empty, 'button')).toEqual({ mode: 'filter' });
  });
});

describe('searchCatalog on Material 3 (no usage)', () => {
  const catalog = buildCatalog(m3Files, { proofs: false });

  it('ranks Chip first for "chip"', () => {
    expect(typeIds(catalog, 'chip')[0]).toBe('chip');
  });
});

describe('searchCatalog reads the library in its own language (decision 26)', () => {
  // The library's text is Portuguese: `usage.when` and the description of one type.
  const specText = readFileSync(join(ui.dir, ui.specFile), 'utf8');
  const spec = JSON.parse(specText) as {
    layers: {
      annotationTypes: {
        id: string;
        description?: string;
        usage?: { when?: string };
      }[];
    }[];
  };
  const button = spec.layers
    .flatMap((l) => l.annotationTypes)
    .find((type) => type.id === 'button')!;
  button.description = 'Botão que dispara uma ação';
  button.usage = { ...button.usage, when: 'Para a ação principal da tela, como Salvar' };
  const files: LibraryFile[] = uiFiles.map((f) =>
    f.path === ui.specFile ? { path: f.path, text: JSON.stringify(spec) } : f,
  );
  const catalog = buildCatalog(files, { proofs: false });

  it('finds the type by a Portuguese question, with accents and case folded', () => {
    expect(typeIds(catalog, 'AÇÃO principal')[0]).toBe('button');
    expect(typeIds(catalog, 'acao principal')[0]).toBe('button');
    const answer = searchCatalog(catalog, 'botao');
    expect(answer.mode).toBe('ranked');
    if (answer.mode === 'ranked') {
      expect(answer.matches[0]!.typeId).toBe('button');
      expect(['name', 'description', 'when', 'alias']).toContain(
        answer.matches[0]!.why.in,
      );
    }
  });
});
