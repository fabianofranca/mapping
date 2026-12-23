import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applySpecialization,
  buildCatalog,
  createProject,
  createStyle,
  createTag,
  findEntry,
  projectIndex,
  type Project,
} from '../../src/model';
import type { LibraryFile } from '../../src/model/library';
import { createScratchProject } from '../../src/store/scratchProject';

// D1 of #5789 (decisions 45 to 47): the Catalog Playground's scratch project.

const ROOT = join(__dirname, '../../libraries/notes');

function files(rel = ''): LibraryFile[] {
  return readdirSync(join(ROOT, rel)).flatMap((name): LibraryFile[] => {
    const path = rel === '' ? name : `${rel}/${name}`;
    if (statSync(join(ROOT, path)).isDirectory()) return files(path);
    return /\.(json|md)$/.test(name)
      ? [{ path, text: readFileSync(join(ROOT, path), 'utf8') }]
      : [];
  });
}

const catalog = buildCatalog(files(), { proofs: false });
const spec = catalog.spec!;
const entry = findEntry(catalog, 'note')!;
const NOW = '2026-01-02T03:04:05.000Z';
const AUTHOR = { name: 'Ada', email: 'ada@example.com' };
const TYPE = { specId: 'notes', typeId: 'note' };

function openProject(): Project {
  let p = createProject({ name: 'open', now: NOW });
  p = applySpecialization(p, spec);
  p = createTag(p, { id: 'T1', set: 'topics', name: 'Alpha' });
  p = createStyle(p, { id: 'S1', type: TYPE, name: 'Info', values: {} });
  return {
    ...p,
    iconPacks: [{ id: 'mine', name: 'Mine', file: 'icons/mine.json', icons: null }],
  };
}

const scratchOf = (open: Project | null) =>
  createScratchProject({
    spec,
    entry,
    open,
    author: () => AUTHOR,
    now: () => NOW,
  });

const annotationOf = (scratch: ReturnType<typeof scratchOf>) =>
  projectIndex(scratch.project.value).annotations.get(scratch.annotationId)!;

describe('createScratchProject', () => {
  it('mounts one loose marking with the preview values on a page of its own, in a copy', () => {
    const open = openProject();
    const before = JSON.stringify(open);
    const scratch = scratchOf(open);
    const p = scratch.project.value;
    const annotation = annotationOf(scratch);
    const marking = projectIndex(p).markings.get(annotation.markingId)!;
    expect(annotation.type).toEqual(TYPE);
    expect(annotation.values?.title).toBe(entry.previewValues?.title);
    expect(marking.containerId).toBeNull();
    expect(marking.created).toMatchObject({ at: NOW, by: AUTHOR });
    expect(p.markings).toHaveLength(1);
    expect(p.pages).toHaveLength(open.pages.length + 1);
    expect(marking.pageId).toBe(p.pages.at(-1)?.id);
    expect(p.specializations).toBe(open.specializations);
    expect(p.styles).toBe(open.styles);
    expect(p.tags).toBe(open.tags);
    expect(p.iconPacks).toBe(open.iconPacks);
    expect(JSON.stringify(open)).toBe(before);
  });

  it('every action changes only the scratch', () => {
    const open = openProject();
    const before = JSON.stringify(open);
    const scratch = scratchOf(open);
    const id = scratch.annotationId;
    scratch.write('title', 'Tried');
    expect(scratch.actions.assignTag(id, 'tags', 'T1').ok).toBe(true);
    expect(scratch.actions.createAndAssignTag(id, 'tags', 'New').ok).toBe(true);
    expect(scratch.actions.applyStyle(id, 'S1').ok).toBe(true);
    expect(annotationOf(scratch).values?.title).toBe('Tried');
    expect(annotationOf(scratch).style).toBe('S1');
    expect(scratch.project.value.tags).toHaveLength(2);
    expect(JSON.stringify(open)).toBe(before);
    expect(scratch.store.referencedImageFiles().size).toBe(0);
  });

  it('adds the samples the project does not have, and drops them once it has its own', () => {
    const scratch = scratchOf(null);
    const p = scratch.project.value;
    expect(p.styles).toHaveLength(1);
    expect(p.tags).toHaveLength(3);
    const id = scratch.annotationId;
    expect(scratch.actions.applyStyle(id, p.styles![0]!.id).ok).toBe(true);
    expect(scratch.actions.assignTag(id, 'tags', p.tags![0]!.id).ok).toBe(true);
    const next = openProject();
    scratch.sync(next);
    expect(scratch.project.value.styles).toEqual(next.styles);
    expect(scratch.project.value.tags).toEqual(next.tags);
    expect(annotationOf(scratch).style).toBeUndefined();
    expect(annotationOf(scratch).values?.tags).toEqual([]);
  });

  it('a change of the open project remakes the copy and keeps what was tried', () => {
    const open = openProject();
    const scratch = scratchOf(open);
    const id = scratch.annotationId;
    scratch.write('title', 'Tried');
    scratch.actions.createAndAssignTag(id, 'tags', 'New');
    const style = scratch.actions.createStyle(TYPE, 'Mine only');
    if (!style.ok) throw new Error(style.error);
    scratch.actions.applyStyle(id, style.value);
    const next = createTag(open, { id: 'T2', set: 'topics', name: 'Beta' });
    scratch.sync(next);
    const p = scratch.project.value;
    expect(p.tags?.map((tag) => tag.name)).toEqual(['Alpha', 'Beta', 'New']);
    expect(p.styles?.map((s) => s.name)).toEqual(['Info', 'Mine only']);
    expect(annotationOf(scratch).values?.title).toBe('Tried');
    expect(annotationOf(scratch).style).toBe(style.value);
    expect(p.markings).toHaveLength(1);
    // A tag that left the open project leaves the copy too.
    scratch.sync({ ...next, tags: next.tags!.filter((tag) => tag.id !== 'T1') });
    expect(scratch.project.value.tags?.map((tag) => tag.name)).toEqual(['Beta', 'New']);
  });

  it('the same open project does not remake the copy', () => {
    const open = openProject();
    const scratch = scratchOf(open);
    const made = scratch.project.value;
    scratch.sync(open);
    expect(scratch.project.value).toBe(made);
  });

  it('restore goes back to the start, tried tags and styles too', () => {
    const open = openProject();
    const scratch = scratchOf(open);
    scratch.write('title', 'Tried');
    scratch.actions.createAndAssignTag(scratch.annotationId, 'tags', 'New');
    scratch.restore();
    expect(annotationOf(scratch).values?.title).toBe(entry.previewValues?.title);
    expect(scratch.project.value.tags).toBe(open.tags);
    expect(scratch.project.value.markings).toHaveLength(1);
  });

  it('without a project it is an empty one with the library applied', () => {
    const scratch = scratchOf(null);
    const p = scratch.project.value;
    expect(p.specializations.map((s) => s.id)).toEqual(['notes']);
    expect(p.markings).toHaveLength(1);
    scratch.sync(null);
    expect(scratch.project.value).toBe(p);
  });

  it('mounts a component thinner than a marking may be, or of a fractional size', () => {
    const thin = {
      ...entry,
      component: { ...entry.component!, size: { width: 240.5, height: 0.25 } },
    };
    const scratch = createScratchProject({ spec, entry: thin, open: null });
    const [marking] = scratch.project.value.markings;
    expect(marking?.rect).toMatchObject({ width: 241, height: 1 });
    scratch.write('title', 'Tried');
    expect(annotationOf(scratch).values?.title).toBe('Tried');
  });

  it('restore takes the preview values of the entry it is given', () => {
    const scratch = scratchOf(null);
    scratch.restore({ ...entry, previewValues: { title: 'Rebuilt' } });
    expect(annotationOf(scratch).values?.title).toBe('Rebuilt');
  });

  it('gives the rows of the preview the ids a nested table needs', () => {
    const nested = {
      ...entry,
      previewValues: { rows: [{ key: 'a', value: 'b' }] },
    };
    const scratch = createScratchProject({ spec, entry: nested, open: null });
    const rows = annotationOf(scratch).values?.rows as { _id?: string }[];
    expect(rows.every((row) => typeof row._id === 'string')).toBe(true);
  });
});
