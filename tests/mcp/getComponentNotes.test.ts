import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_DOC_BYTES } from '../../mcp/docFiles';
import { ok } from './proposalSupport';
import { connect, type Connection } from './workspace';

// Stage #4355, FN1: `get_component` returns the free section's text (`notesPath`, `notes`), the hint when
// the file is missing, and nothing for a type without `notes`; `get_specialization` returns the keys as
// written; `validate_specialization` gates them at the new `formatVersion`.

const NOTES_TEXT = '# Usage\n\n> [!TIP]\n> Use it once per screen.\n';
type Json = Record<string, unknown>;

function specOf(formatVersion: number): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'notes-lib',
    name: 'Notes library',
    version: 1,
    catalogPage: { sections: ['notes', 'doc'], notesTitle: 'Usage guide' },
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'card',
            name: 'Card',
            fields: [],
            doc: 'docs/shared.md',
            notes: 'notes/card.md',
          },
          {
            id: 'ghost',
            name: 'Ghost',
            fields: [],
            doc: 'docs/shared.md',
            notes: 'notes/ghost.md',
          },
          { id: 'plain', name: 'Plain', fields: [] },
          { id: 'only', name: 'Only notes', fields: [], notes: 'notes/only.md' },
          { id: 'huge', name: 'Huge notes', fields: [], notes: 'notes/huge.md' },
        ],
      },
    ],
  };
}

let root: string;
let mcp: Connection;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-notes-'));
  const dir = join(root, 'lib', 'notes');
  mkdirSync(join(dir, 'notes'), { recursive: true });
  mkdirSync(join(dir, 'docs'), { recursive: true });
  writeFileSync(join(dir, 'docs', 'shared.md'), '# Shared\n');
  writeFileSync(join(dir, 'notes.spec.json'), JSON.stringify(specOf(38)));
  writeFileSync(join(dir, 'notes', 'card.md'), NOTES_TEXT);
  writeFileSync(join(dir, 'notes', 'only.md'), NOTES_TEXT);
  writeFileSync(join(dir, 'notes', 'huge.md'), 'x'.repeat(MAX_DOC_BYTES + 1));
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

const component = async (type: string) =>
  ok(await mcp.call<Json>('get_component', { path: 'lib/notes', type }));

describe('get_component and notes', () => {
  it('returns notesPath and the text for a type with notes', async () => {
    const got = await component('card');
    expect(got.notesPath).toBe('notes/card.md');
    expect(got.notes).toBe(NOTES_TEXT);
    expect(got.hint).toBeUndefined();
  });

  it('with the file missing returns notes null and the hint', async () => {
    const got = await component('ghost');
    expect(got.notesPath).toBe('notes/ghost.md');
    expect(got.notes).toBeNull();
    expect(String(got.hint)).toContain(
      "the type's notes file is missing from the package; run validate_library",
    );
  });

  it('a type with only notes (no component, no doc) has no "fields only" hint', async () => {
    const got = await component('only');
    expect(got.notes).toBe(NOTES_TEXT);
    expect(got.hint).toBeUndefined();
  });

  it('notes over the document size limit are not read, with the flag and a hint', async () => {
    const got = await component('huge');
    expect(got.notesPath).toBe('notes/huge.md');
    expect(got.notes).toBeNull();
    expect(got.notesTooLarge).toBe(true);
    expect(String(got.hint)).toContain(
      `the notes file notes/huge.md exceeds ${MAX_DOC_BYTES} bytes and was not read; open the file in the package`,
    );
    expect(String(got.hint)).not.toContain('missing');
  });

  it('a type without notes returns neither key', async () => {
    const got = await component('plain');
    expect('notesPath' in got).toBe(false);
    expect('notes' in got).toBe(false);
  });
});

describe('validate_specialization and the notes keys', () => {
  const validate = async (formatVersion: number) =>
    ok(
      await mcp.call<{
        valid: boolean;
        errors: string[];
        issues?: { path: string; message: string }[];
      }>('validate_specialization', { text: JSON.stringify(specOf(formatVersion)) }),
    );

  it('accepts the three keys at 38, with no error', async () => {
    const result = await validate(38);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('refuses each one at 37, at its own path', async () => {
    const result = await validate(37);
    expect(result.valid).toBe(false);
    const paths = (result.issues ?? []).map((i) => i.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'layers[0].annotationTypes[0].notes',
        'layers[0].annotationTypes[1].notes',
        'catalogPage.sections[0]',
        'catalogPage.notesTitle',
      ]),
    );
    expect(
      (result.issues ?? []).every((i) =>
        i.message.includes('only allowed with formatVersion 38'),
      ),
    ).toBe(true);
  });
});
