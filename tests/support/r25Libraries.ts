import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

// The R25 library builder (stage #4525, decision 16): builds in a temporary `ROOT` the libraries
// that R25.1 to R25.60 use, with the same commands the script's setup runs in the shell (`cp -r`,
// `fiel.mjs`, `tokens.mjs` and the `node -e` texts), so a test checks what the manual round builds.

/** The libraries R25.1 to R25.60 build, by the folder name the script gives them. */
export type R25Library =
  | 'm3-fiel'
  | 'm3-fiel-v3'
  | 'm3-tokens'
  | 'm3-tokens-error'
  | 'm3-tokens-v14'
  | 'icones'
  | 'icones-erro'
  | 'icones-sem'
  | 'icones-v14'
  | 'icones-nuvem'
  | 'm3-tela'
  | 'm3-tela-v3'
  | 'm3-tela-st'
  | 'm3-tela-st9'
  | 'm3-pino'
  | 'm3-img'
  | 'measured'
  | 'measured-v14';

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const REPO = resolve('.');
const M3 = join(REPO, 'libraries/material3-compose');

/** Runs `node` with `args` (a file path or a script): the setup's `node` calls. */
function node(...args: string[]): void {
  execFileSync('node', args, { stdio: 'pipe' });
}

/** The `node -e` of the setup, as a function over one JSON file (`ROOT` stays a real path). */
function editJson(file: string, edit: (doc: Doc) => void): void {
  const doc = JSON.parse(readFileSync(file, 'utf8')) as Doc;
  edit(doc);
  writeFileSync(file, JSON.stringify(doc, null, 2));
}

/** `cp -r from to` inside `root` (names, not paths). */
function copy(root: string, from: string, to: string): string {
  cpSync(join(root, from), join(root, to), { recursive: true });
  return join(root, to);
}

/** A fresh empty `ROOT` (a temporary folder); remove it with `removeR25Root`. */
export function makeR25Root(): string {
  return mkdtempSync(join(tmpdir(), 'r25-root-'));
}

/** Deletes a `ROOT` made by `makeR25Root`. */
export function removeR25Root(root: string): void {
  rmSync(root, { recursive: true, force: true });
}

const builders: Record<R25Library, (root: string) => void> = {
  // R25.1
  'm3-fiel': (root) => {
    cpSync(M3, join(root, 'm3-fiel'), { recursive: true });
    node(join(REPO, 'scripts/testing/fiel.mjs'), join(root, 'm3-fiel'), '4');
  },
  // R25.2
  'm3-fiel-v3': (root) => {
    const dir = copyBuilt(root, 'm3-fiel', 'm3-fiel-v3');
    node(join(REPO, 'scripts/testing/fiel.mjs'), dir, '3');
  },
  // R25.22
  'm3-tokens': (root) => {
    cpSync(M3, join(root, 'm3-tokens'), { recursive: true });
    node(join(REPO, 'scripts/testing/tokens.mjs'), join(root, 'm3-tokens'));
  },
  // R25.23
  'm3-tokens-error': (root) => {
    cpSync(M3, join(root, 'm3-tokens-error'), { recursive: true });
    node(
      join(REPO, 'scripts/testing/tokens.mjs'),
      join(root, 'm3-tokens-error'),
      'error',
    );
  },
  'm3-tokens-v14': (root) => {
    const dir = copyBuilt(root, 'm3-tokens', 'm3-tokens-v14');
    editJson(join(dir, 'material3-compose.spec.json'), (s) => {
      s['formatVersion'] = 14;
    });
  },
  // R25.37
  icones: (root) => {
    cpSync(join(REPO, 'tests/fixtures/icons'), join(root, 'icones'), { recursive: true });
  },
  // R25.38
  'icones-erro': (root) => {
    const dir = copyBuilt(root, 'icones', 'icones-erro');
    editJson(join(dir, 'components/badge.json'), (c) => {
      c['template'].children[0].name = 'nuvem';
    });
  },
  // R25.39
  'icones-sem': (root) => {
    const dir = copyBuilt(root, 'icones', 'icones-sem');
    rmSync(join(dir, 'icons/set.json'));
  },
  'icones-v14': (root) => {
    const dir = copyBuilt(root, 'icones', 'icones-v14');
    editJson(join(dir, 'icons.spec.json'), (s) => {
      s['formatVersion'] = 14;
    });
  },
  // R25.40
  'icones-nuvem': (root) => {
    const dir = copyBuilt(root, 'icones', 'icones-nuvem');
    editJson(join(dir, 'icons.spec.json'), (s) => {
      s['layers'][0].annotationTypes[0].fields[0].options.push('nuvem');
    });
  },
  // R25.43
  'm3-tela': (root) => {
    cpSync(M3, join(root, 'm3-tela'), { recursive: true });
    editJson(join(root, 'm3-tela/components/divider.json'), tela(4));
  },
  'm3-tela-v3': (root) => {
    const dir = copyBuilt(root, 'm3-tela', 'm3-tela-v3');
    editJson(join(dir, 'components/divider.json'), tela(3));
  },
  // R25.44
  'm3-tela-st': (root) => {
    const dir = copyBuilt(root, 'm3-tela', 'm3-tela-st');
    editJson(join(dir, 'material3-compose.spec.json'), (s) => {
      s['formatVersion'] = Math.max(s['formatVersion'], 15);
      for (const l of s['layers'])
        for (const t of l.annotationTypes) if (t.id === 'divider') t.structural = true;
    });
  },
  'm3-tela-st9': (root) => {
    const dir = copyBuilt(root, 'm3-tela', 'm3-tela-st9');
    editJson(join(dir, 'material3-compose.spec.json'), (s) => {
      s['formatVersion'] = 14;
      for (const l of s['layers'])
        for (const t of l.annotationTypes)
          if (t.id === 'divider') {
            delete t.component;
            t.structural = true;
          }
    });
  },
  // R25.46
  'm3-pino': (root) => {
    const dir = copyBuilt(root, 'm3-tela', 'm3-pino');
    writeFileSync(
      join(dir, 'components/divider.json'),
      JSON.stringify(
        {
          format: 'mapping-component',
          formatVersion: 4,
          id: 'divider',
          name: 'Divider',
          size: { width: 40, height: 40 },
          screen: { anchor: 'top-left' },
          preview: { orientation: 'horizontal', thickness: 1, inset: 0 },
          template: {
            type: 'frame',
            name: 'pino',
            width: 40,
            height: 40,
            fill: '#AA0044',
          },
        },
        null,
        2,
      ),
    );
  },
  // R25.49
  'm3-img': (root) => {
    const dir = copyBuilt(root, 'm3-tokens', 'm3-img');
    writeFileSync(
      join(dir, 'components/card.json'),
      JSON.stringify(
        {
          format: 'mapping-component',
          formatVersion: 4,
          id: 'card',
          name: 'Card',
          size: { width: 160, height: 48 },
          template: {
            type: 'frame',
            layout: { type: 'row', align: 'center', justify: 'center' },
            cornerRadius: 12,
            fill: { $token: 'primary' },
            stroke: { color: '#1B5E20', width: 4, align: 'outside' },
            shadow: { color: '#00000080', y: 4, blur: 8 },
            children: [
              {
                type: 'text',
                text: 'Salvar',
                color: '#FFFFFF',
                font: { size: 16, weight: 700, lineHeight: 20 },
              },
            ],
          },
        },
        null,
        2,
      ),
    );
  },
  // R25.58
  measured: (root) => {
    const dir = join(root, 'measured');
    cpSync(join(REPO, 'examples/libraries/measured'), dir, { recursive: true });
    rmSync(join(dir, 'plugins'), { recursive: true, force: true });
    rmSync(join(dir, 'examples'), { recursive: true, force: true });
    cpSync(
      join(REPO, 'tests/fixtures/measured-v15.spec.json'),
      join(dir, 'measured.spec.json'),
    );
  },
  'measured-v14': (root) => {
    const dir = copyBuilt(root, 'measured', 'measured-v14');
    editJson(join(dir, 'measured.spec.json'), (s) => {
      s['formatVersion'] = 14;
    });
  },
};

/** R25.43's `node -e` over `divider.json`, at the component version `version`. */
function tela(version: number): (c: Doc) => void {
  return (c) => {
    c['formatVersion'] = version;
    c['screen'] = { anchor: 'top-left' };
    c['template'].children[0].stroke = { color: '#000000', width: 2, scale: false };
  };
}

/** Builds `from` first when it is not in `root` yet, then copies it to `to` (the setup's `cp -r`). */
function copyBuilt(root: string, from: R25Library, to: string): string {
  if (!isDir(join(root, from))) builders[from](root);
  return copy(root, from, to);
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Builds the library `id` in `root` the way the script's setup does and returns its folder.
 * A library that is already there is returned as it is, so a step can ask for one it needs.
 */
export function buildR25Library(root: string, id: R25Library): string {
  if (!isDir(join(root, id))) builders[id](root);
  return join(root, id);
}

/** The files of a built library, by `/` path from its folder (what a zip or a folder seed holds). */
export function libraryFiles(dir: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const walk = (current: string): void => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else files.set(relative(dir, path).split('\\').join('/'), readFileSync(path));
    }
  };
  walk(dir);
  return files;
}

/** Makes `ROOT/<name>` (an empty folder), as the script's `mkdir` of the projects. */
export function makeRootFolder(root: string, name: string): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}
