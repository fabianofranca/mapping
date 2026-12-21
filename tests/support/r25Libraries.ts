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

/** The libraries R25.1 to R25.135 build, by the folder name the script gives them. */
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
  | 'measured-v14'
  | 'm3-cap'
  | 'm3-fx'
  | 'm3-rot'
  | 'm3-sombras'
  | 'm3-herdada'
  | 'm3-just'
  | 'm3-alinh'
  | 'm3-alinh-v3'
  | 'm3-grade'
  | 'm3-grade-erro'
  | 'm3-grade-v3'
  | 'm3-intr'
  | 'm3-intr-v3'
  | 'm3-let'
  | 'm3-let-undefined'
  | 'm3-let-cycle'
  | 'm3-let-type'
  | 'm3-let-name'
  | 'm3-let-v3'
  | 'm3-ancora'
  | 'm3-ancora-v3'
  | 'm3-ancora-nome'
  | 'm3-hug'
  | 'm3-hug2';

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
  // R25.67
  'm3-cap': (root) => {
    const dir = copyBuilt(root, 'm3-tokens', 'm3-cap');
    const t = (v: string): Doc => ({
      type: 'text',
      text: 'HHHH',
      color: '#000000',
      width: 100,
      height: 'fill',
      font: { family: 'sans-serif', size: 16, lineHeight: 20, verticalAlign: v },
    });
    writeJson(join(dir, 'components/card.json'), {
      format: 'mapping-component',
      formatVersion: 4,
      id: 'card',
      name: 'Card',
      size: { width: 220, height: 40 },
      template: {
        type: 'frame',
        fill: '#CFD8DC',
        layout: { type: 'row', gap: 20 },
        children: [t('middle'), t('cap-middle')],
      },
    });
  },
  // R25.71, R25.75, R25.79, R25.83 and R25.87
  'm3-fx': (root) => scripted(root, 'm3-fx', 'fx.mjs'),
  'm3-rot': (root) => scripted(root, 'm3-rot', 'rot.mjs'),
  'm3-sombras': (root) => scripted(root, 'm3-sombras', 'sombras.mjs'),
  'm3-herdada': (root) => scripted(root, 'm3-herdada', 'herdada.mjs'),
  'm3-just': (root) => scripted(root, 'm3-just', 'justificado.mjs'),
  // R25.99 (the CF12 block of the Setup) and R25.107
  'm3-alinh': (root) => cf12(copyBuilt(root, 'm3-tokens', 'm3-alinh')),
  'm3-alinh-v3': (root) => {
    const dir = copyBuilt(root, 'm3-alinh', 'm3-alinh-v3');
    setVersion3(dir, ['card', 'box', 'lazy-column']);
  },
  // R25.108 (the CF13 block of the Setup), R25.115 and R25.116
  'm3-grade': (root) => cf13(copyBuilt(root, 'm3-tokens', 'm3-grade')),
  'm3-grade-erro': (root) => {
    const dir = copyBuilt(root, 'm3-grade', 'm3-grade-erro');
    const ed = (id: string, f: (t: Doc) => void): void =>
      editJson(join(dir, 'components', id + '.json'), (c) => f(c['template']));
    ed('card', (t) => {
      t['layout'].minColumnWidth = 100;
    });
    ed('lazy-column', (t) => {
      t['children'][0].span = 2;
      t['children'][1].width = 20;
    });
    ed('navigation-bar', (t) => {
      Object.assign(t['children'][0], { direction: 'row', distribute: 'fill' });
    });
  },
  'm3-grade-v3': (root) => {
    const dir = copyBuilt(root, 'm3-grade', 'm3-grade-v3');
    setVersion3(dir, ['card', 'box', 'lazy-column', 'navigation-bar']);
  },
  // R25.117 (the CF14 block of the Setup)
  'm3-intr': (root) => cf14(copyBuilt(root, 'm3-tokens', 'm3-intr')),
  'm3-intr-v3': (root) => {
    const dir = copyBuilt(root, 'm3-intr', 'm3-intr-v3');
    setVersion3(dir, ['card', 'box', 'lazy-column']);
  },
  // R25.121 and R25.122
  'm3-let': (root) => scripted(root, 'm3-let', 'let.mjs'),
  'm3-let-undefined': (root) =>
    scripted(root, 'm3-let-undefined', 'let.mjs', 'undefined'),
  'm3-let-cycle': (root) => scripted(root, 'm3-let-cycle', 'let.mjs', 'cycle'),
  'm3-let-type': (root) => scripted(root, 'm3-let-type', 'let.mjs', 'type'),
  'm3-let-name': (root) => scripted(root, 'm3-let-name', 'let.mjs', 'name'),
  'm3-let-v3': (root) => scripted(root, 'm3-let-v3', 'let.mjs', 'v3'),
  // R25.126 (the test tooltip of the Setup) and R25.130
  'm3-ancora': (root) => {
    cpSync(M3, join(root, 'm3-ancora'), { recursive: true });
    ancora(join(root, 'm3-ancora'));
  },
  'm3-ancora-v3': (root) => {
    const dir = copyBuilt(root, 'm3-ancora', 'm3-ancora-v3');
    setVersion3(dir, ['card']);
  },
  'm3-ancora-nome': (root) => {
    const dir = copyBuilt(root, 'm3-ancora', 'm3-ancora-nome');
    editJson(join(dir, 'components/card.json'), (c) => {
      const seta = c['template'].children[0];
      seta.anchors = JSON.parse(
        JSON.stringify(seta.anchors).split('$anchor.x').join('$anchor.foo'),
      );
      c['anchor'].align = 'middle';
    });
  },
  // R25.131
  'm3-hug': (root) => scripted(root, 'm3-hug', 'hug-fill.mjs'),
  'm3-hug2': (root) => scripted(root, 'm3-hug2', 'hug-fill.mjs', 'two'),
};

/** Every library id this builder knows, in the script's order. */
export const R25_LIBRARY_IDS = Object.keys(builders) as R25Library[];

/** `cp -r m3-tokens <id>` and `node REPO/scripts/testing/<script> ROOT/<id> [arg]`. */
function scripted(root: string, id: R25Library, script: string, arg?: string): void {
  const dir = copyBuilt(root, 'm3-tokens', id);
  node(join(REPO, 'scripts/testing', script), dir, ...(arg === undefined ? [] : [arg]));
}

/** `fs.writeFileSync(file, JSON.stringify(doc))`, as the setup's `node -e` blocks write. */
function writeJson(file: string, doc: Doc): void {
  writeFileSync(file, JSON.stringify(doc));
}

/** A component file written as the CF blocks' `w(id, name, size, template, extra)`. */
function writeComponent(
  dir: string,
  id: string,
  name: string,
  size: Doc,
  template: Doc,
  extra?: Doc,
): void {
  writeJson(
    join(dir, 'components', id + '.json'),
    Object.assign(
      { format: 'mapping-component', formatVersion: 4, id, name, size, template },
      extra,
    ),
  );
}

/** The `formatVersion=3` `node -e` of R25.107, R25.116, R25.117 and R25.130 over `ids`. */
function setVersion3(dir: string, ids: string[]): void {
  for (const id of ids) {
    const file = join(dir, 'components', id + '.json');
    const c = JSON.parse(readFileSync(file, 'utf8')) as Doc;
    c['formatVersion'] = 3;
    writeJson(file, c);
  }
}

/** The "CF12 library" block of the Setup. */
function cf12(dir: string): void {
  const cellOf = (a: string, j: string, c: number, r: number): Doc => ({
    type: 'frame',
    name: 'cell',
    width: 50,
    height: 50,
    anchors: { left: 50 * c, top: 50 * r },
    layout: { type: 'none', align: a, justify: j },
    children: [{ type: 'rect', name: 'mark', width: 10, height: 10, fill: '#B3261E' }],
  });
  const strip = (x: number, a: string, j: string): Doc => ({
    type: 'frame',
    name: 'strip',
    width: 50,
    height: 50,
    anchors: { left: x, top: 150 },
    layout: { type: 'none', align: a, justify: j },
    children: [
      {
        type: 'frame',
        name: 'piece',
        width: 'hug',
        height: 'hug',
        fill: '#1565C0',
        children: [{ type: 'rect', width: 10, height: 10, fill: 'none' }],
      },
    ],
  });
  const P = ['start', 'center', 'end'];
  const cells: Doc[] = [];
  P.forEach((a, r) => P.forEach((j, c) => cells.push(cellOf(a, j, c, r))));
  cells.push(
    strip(0, 'stretch', 'stretch'),
    strip(50, 'stretch', 'end'),
    strip(100, 'start', 'start'),
  );
  writeComponent(
    dir,
    'card',
    'Card',
    { width: 150, height: 200 },
    {
      type: 'frame',
      fill: '#ECEFF1',
      layout: { type: 'none' },
      children: cells,
    },
  );
  const boxOf = (id: string, name: string, clip: boolean): void =>
    writeComponent(
      dir,
      id,
      name,
      { width: 200, height: 160 },
      {
        type: 'frame',
        fill: '#ECEFF1',
        layout: { type: 'none' },
        children: [
          {
            type: 'slot',
            name: 'content',
            fill: '#B0BEC5',
            anchors: { left: 20, right: 20, top: 20 },
            height: 60,
            clip,
          },
        ],
      },
    );
  boxOf('box', 'Box', true);
  boxOf('lazy-column', 'LazyColumn', false);
  writeComponent(
    dir,
    'spacer',
    'Spacer',
    { width: 120, height: 40 },
    {
      type: 'frame',
      fill: '#E65100',
    },
  );
}

/** The "CF13 library" block of the Setup. */
function cf13(dir: string): void {
  const r = (name: string, fill: string, extra?: Doc): Doc =>
    Object.assign({ type: 'rect', name, height: 20, fill }, extra);
  writeComponent(
    dir,
    'card',
    'Card',
    { width: 160, height: 100 },
    {
      type: 'frame',
      fill: '#ECEFF1',
      layout: { type: 'grid', columns: 3, gap: 10, lineGap: 10, padding: 10 },
      children: [
        r('a', '#B3261E', { span: 2 }),
        r('b', '#1565C0'),
        r('c', '#1B5E20', { span: 2 }),
        r('d', '#E65100', { span: 2 }),
        r('e', '#4A148C'),
      ],
    },
  );
  writeComponent(
    dir,
    'box',
    'Box',
    { width: 400, height: 76 },
    {
      type: 'frame',
      fill: '#ECEFF1',
      layout: { type: 'grid', minColumnWidth: 120, gap: 8, lineGap: 8 },
      children: [1, 2, 3, 4, 5, 6, 7].map((i) => r('c' + i, '#1565C0')),
    },
  );
  const p = (name: string, fill: string, weight: number): Doc => ({
    type: 'rect',
    name,
    fill,
    weight,
  });
  writeComponent(
    dir,
    'lazy-column',
    'LazyColumn',
    { width: 200, height: 30 },
    {
      type: 'frame',
      layout: { type: 'row' },
      children: [p('p1', '#B3261E', 1), p('p2', '#1565C0', 2), p('p3', '#1B5E20', 1)],
    },
  );
  writeComponent(
    dir,
    'navigation-bar',
    'Navigation bar',
    { width: 300, height: 60 },
    {
      type: 'frame',
      fill: '#FFFFFF',
      layout: { type: 'column', padding: 10 },
      children: [
        {
          type: 'repeat',
          name: 'segments',
          field: 'items',
          width: 'hug',
          layout: { type: 'grid', columns: { $rows: 'items' }, gap: 4 },
          template: {
            type: 'frame',
            name: 'segment',
            fill: '#4FC3F7',
            layout: { type: 'row', padding: 4 },
            children: [
              {
                type: 'text',
                name: 'label',
                text: { $field: 'label' },
                color: '#000000',
              },
            ],
          },
        },
      ],
    },
  );
  const nb = join(dir, 'components/navigation-bar.json');
  const c = JSON.parse(readFileSync(nb, 'utf8')) as Doc;
  c['preview'] = {
    items: [
      { label: 'A', icon: '', selected: 'false' },
      { label: 'B', icon: '', selected: 'false' },
    ],
  };
  writeJson(nb, c);
  const sf = join(dir, 'material3-compose.spec.json');
  const sp = JSON.parse(readFileSync(sf, 'utf8')) as Doc;
  for (const l of sp['layers'])
    for (const t of l.annotationTypes)
      if (t.id === 'navigation-bar') {
        // A4 of #5493: the swapped bar draws the rows of an `items` table, not the `navigation-bar-item` children.
        delete t.slots;
        if (t.code?.compose?.slots !== undefined) delete t.code.compose.slots;
        if (!t.fields.some((f: Doc) => f['key'] === 'items'))
          t.fields.unshift({
            key: 'items',
            label: 'items',
            type: 'table',
            columns: [
              { key: 'label', label: 'Label', type: 'string' },
              { key: 'icon', label: 'Icon', type: 'icon' },
              { key: 'iconDescription', label: 'Icon description', type: 'string' },
              {
                key: 'selected',
                label: 'Selected',
                type: 'enum',
                options: ['true', 'false'],
              },
            ],
          });
        t.fields = t.fields.filter((f: Doc) => f['key'] !== 'interaction');
        t.examples = t.examples.filter(
          (e: Doc) => (e['values'] || {}).interaction === undefined,
        );
        // The table has no rows by default now: the examples carry two, so the grid has columns.
        for (const e of t.examples)
          e['values'] = {
            ...(e['values'] || {}),
            items: [{ label: 'A' }, { label: 'B' }],
          };
      }
  for (const m of sp['migrations'] ?? [])
    m.steps = m.steps.filter(
      (st: Doc) => !(st['op'] === 'rows-to-children' && st['type'] === 'navigation-bar'),
    );
  writeJson(sf, sp);
  dropPatterns(dir);
}

/**
 * The swapped copies (CF13 and CF14) replace `lazy-column` by a frame with no slot, so the `patterns` of the library
 * (their list pane is a `lazy-column` with children) would be an error: the guide's `node -e` drops them.
 */
function dropPatterns(dir: string): void {
  const sf = join(dir, 'material3-compose.spec.json');
  const sp = JSON.parse(readFileSync(sf, 'utf8')) as Doc;
  delete sp['patterns'];
  writeJson(sf, sp);
  rmSync(join(dir, 'patterns'), { recursive: true });
}

/** The "CF14 library" block of the Setup. */
function cf14(dir: string): void {
  const t = (name: string, text: string): Doc => ({
    type: 'text',
    name,
    text,
    font: { size: 10 },
    color: '#000000',
  });
  const r = (name: string, fill: string): Doc => ({
    type: 'rect',
    name,
    width: 100,
    height: 20,
    fill,
  });
  writeComponent(
    dir,
    'card',
    'Card',
    { width: 300, height: 80 },
    {
      type: 'frame',
      fill: '#FFFFFF',
      layout: { type: 'row', padding: 10, gap: 10 },
      children: [
        {
          type: 'frame',
          name: 'minimum',
          width: 'min-content',
          height: 'hug',
          fill: '#4FC3F7',
          layout: { type: 'column' },
          children: [Object.assign(t('words', 'A BBBBBBBB CC'), { width: 'fill' })],
        },
        {
          type: 'frame',
          name: 'reference',
          width: 'max-content',
          height: 'hug',
          fill: '#FFB74D',
          layout: { type: 'column' },
          children: [t('word', 'BBBBBBBB')],
        },
      ],
    },
  );
  writeComponent(
    dir,
    'box',
    'Box',
    { width: 340, height: 70 },
    {
      type: 'frame',
      fill: '#FFFFFF',
      layout: { type: 'column' },
      children: [
        {
          type: 'frame',
          name: 'window',
          width: 220,
          height: 70,
          layout: { type: 'column' },
          children: [
            {
              type: 'frame',
              name: 'lane',
              width: 'max-content',
              height: 'hug',
              fill: '#ECEFF1',
              layout: { type: 'row', wrap: 'wrap', gap: 10 },
              children: [r('a', '#B3261E'), r('b', '#1565C0'), r('c', '#1B5E20')],
            },
          ],
        },
      ],
    },
  );
  writeComponent(
    dir,
    'lazy-column',
    'LazyColumn',
    { width: 200, height: 40 },
    {
      type: 'frame',
      fill: '#4FC3F7',
      layout: { type: 'column', padding: 10 },
      children: [t('label', 'Sem quebra de linha aqui')],
    },
    { sizing: { width: 'max-content', height: 'hug' } },
  );
  dropPatterns(dir);
}

/** The `node -e` of the R25.126 Setup: the test tooltip, written over the `card` of `m3-ancora`. */
function ancora(dir: string): void {
  const x4 = { $sub: [{ $field: '$anchor.x' }, 4] };
  const y4 = { $sub: [{ $field: '$anchor.y' }, 4] };
  const sw = (cases: Doc, def: number): Doc => ({
    $switch: '$anchor.side',
    cases,
    default: def,
  });
  writeJson(join(dir, 'components/card.json'), {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'card',
    name: 'Card',
    size: { width: 80, height: 40 },
    anchor: { side: 'top', align: 'center', offset: { main: 8, cross: 0 } },
    template: {
      type: 'frame',
      name: 'raiz',
      fill: '#1565C0',
      layout: { type: 'none' },
      children: [
        {
          type: 'rect',
          name: 'seta',
          width: 8,
          height: 8,
          fill: '#E65100',
          anchors: {
            left: sw({ top: x4, bottom: x4, start: 72, end: 0 }, 36),
            top: sw({ top: 32, bottom: 0, start: y4, end: y4 }, 16),
          },
        },
      ],
    },
  });
  // The tooltip has no slot to hold the type's `slots` (B1 of #5319).
  const specFile = join(dir, 'material3-compose.spec.json');
  const spec = JSON.parse(readFileSync(specFile, 'utf8')) as Doc;
  for (const layer of spec['layers'])
    for (const type of layer.annotationTypes)
      if (type.id === 'card') {
        delete type.slots;
        if (type.code?.compose) delete type.code.compose.slots;
      }
  writeJson(specFile, spec);
}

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
