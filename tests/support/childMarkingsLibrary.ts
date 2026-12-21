import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// A library at two versions for the migration steps that create markings (delivery #5493, A1): it is the
// `child-layout` fixture with a table `items` on the `row` type at version 1 and, at version 2, that table gone and
// a `rows-to-children` step that turns each row into a `text` child marking in the `content` slot.

export const CHILD_LAYOUT_DIR = resolve('tests/fixtures/child-layout');
export const CHILD_SPEC_ID = 'child-layout';
export const CHILD_SPEC_NAME = `${CHILD_SPEC_ID}.spec.json`;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The spec file at `version` (1 holds the table, 2 migrates it into children). */
export function childMarkingsSpec(version: 1 | 2): Json {
  const spec = JSON.parse(
    readFileSync(join(CHILD_LAYOUT_DIR, CHILD_SPEC_NAME), 'utf8'),
  ) as Json;
  spec.formatVersion = 47;
  spec.version = version;
  for (const layer of spec.layers as Json[]) {
    for (const type of layer.annotationTypes as Json[]) {
      if (type.id !== 'row') continue;
      if (version === 1) {
        type.fields.push({
          key: 'items',
          type: 'table',
          columns: [{ key: 'text', type: 'string' }],
        });
      }
    }
  }
  if (version === 2) {
    spec.migrations = [
      {
        from: 1,
        to: 2,
        steps: [
          {
            op: 'rows-to-children',
            type: 'row',
            field: 'items',
            slot: 'content',
            childType: 'text',
            columns: { text: 'text' },
          },
        ],
      },
    ];
  }
  return spec;
}

/** The package files at `version`, by path inside the library folder. */
export function childMarkingsFiles(version: 1 | 2): Map<string, string> {
  const files = new Map<string, string>([
    [CHILD_SPEC_NAME, JSON.stringify(childMarkingsSpec(version))],
  ]);
  for (const id of ['row', 'text', 'column', 'box', 'grid', 'flow', 'icon']) {
    files.set(
      `components/${id}.json`,
      readFileSync(join(CHILD_LAYOUT_DIR, 'components', `${id}.json`), 'utf8'),
    );
  }
  return files;
}

/** Writes the library at `version` into `folder` (a folder of the project's `specs/`). */
export function writeChildMarkingsLibrary(folder: string, version: 1 | 2): void {
  mkdirSync(join(folder, 'components'), { recursive: true });
  for (const [path, text] of childMarkingsFiles(version)) {
    writeFileSync(join(folder, path), text);
  }
  void cpSync;
}
