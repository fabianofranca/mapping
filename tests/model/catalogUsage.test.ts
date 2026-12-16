// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildCatalog, catalogUsage, findEntry } from '../../src/model';
import { files as material3Files } from '../support/material3Library';
import { SCREEN_LIBRARIES, libraryFiles } from '../support/screenLibraries';

// Stage #3658, B1 (decision 22): what the "When to use" block of the component page shows.

const ui = SCREEN_LIBRARIES.find((lib) => lib.id === 'ui')!;
const uiCatalog = buildCatalog(libraryFiles(ui), { proofs: false });
const material3 = buildCatalog(material3Files, { proofs: false });

function usageOf(catalog: ReturnType<typeof buildCatalog>, typeId: string) {
  const entry = findEntry(catalog, typeId);
  if (entry === undefined) throw new Error(`no entry ${typeId}`);
  return catalogUsage(catalog, entry);
}

describe('catalogUsage', () => {
  it('gives when, whenNot, aliases and related in the file order (ui screen)', () => {
    const usage = usageOf(uiCatalog, 'screen')!;
    expect(usage.when).toMatch(/^The root of every screen/);
    expect(usage.whenNot).toMatch(/^Do not nest a screen/);
    expect(usage.aliases).toEqual(['page', 'scaffold']);
    expect(usage.related.map((r) => r.id)).toEqual(['app-bar', 'column', 'nav-bar']);
    expect(usage.related.every((r) => typeof r.name === 'string')).toBe(true);
    expect(usage.related[0]).toEqual({
      id: 'app-bar',
      name: findEntry(uiCatalog, 'app-bar')!.type.name,
    });
  });

  it('every one of the 27 ui types gives a usage', () => {
    const entries = uiCatalog.layers.flatMap((l) => l.entries);
    expect(entries).toHaveLength(27);
    for (const entry of entries) expect(catalogUsage(uiCatalog, entry)).not.toBeNull();
  });

  it('carries the profile with the source of each part', () => {
    const all = uiCatalog.layers
      .flatMap((l) => l.entries)
      .map((e) => catalogUsage(uiCatalog, e)!.profile);
    const sources = [
      ...all.flatMap((p) => (p.role === undefined ? [] : [p.role.source])),
      ...all.flatMap((p) => (p.emphasis === undefined ? [] : [p.emphasis.source])),
    ];
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) expect(['declared', 'inferred']).toContain(source);
    expect(all.some((p) => p.emphasis !== undefined)).toBe(true);
  });

  it('keeps name: null for a related id with no entry', () => {
    const entry = findEntry(uiCatalog, 'screen')!;
    const patched = {
      ...entry,
      type: {
        ...entry.type,
        usage: { ...entry.type.usage, related: ['column', 'ghost-type'] },
      },
    };
    const usage = catalogUsage(uiCatalog, patched)!;
    expect(usage.related).toEqual([
      { id: 'column', name: findEntry(uiCatalog, 'column')!.type.name },
      { id: 'ghost-type', name: null },
    ]);
  });

  it('a Material 3 button without usage gives only the profile', () => {
    const entry = findEntry(material3, 'button')!;
    const bare = { ...entry, type: { ...entry.type, usage: undefined } };
    const usage = catalogUsage(material3, bare)!;
    expect(usage.when).toBeUndefined();
    expect(usage.whenNot).toBeUndefined();
    expect(usage.aliases).toEqual([]);
    expect(usage.related).toEqual([]);
    expect(usage.profile.role).toEqual({ id: 'button', source: 'declared' });
  });

  it('a type with neither usage nor a profile gives null', () => {
    const entry = findEntry(uiCatalog, 'screen')!;
    const bare = {
      ...entry,
      type: { ...entry.type, id: 'zzz', name: 'Zzz', usage: undefined, fields: [] },
    };
    expect(catalogUsage(uiCatalog, bare)).toBeNull();
  });
});
