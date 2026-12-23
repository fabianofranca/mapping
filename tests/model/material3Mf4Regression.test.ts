// MF4 (stage #899): scene regression of the examples of the types the phase touches. The scene from before the phase
// (`tests/fixtures/material3-mf4-before.json`, recorded with library v6) stays equal within ≤ 0.5 px per node,
// except where the change is the purpose (EXCEPTIONS: shadow, inherited color, gap, justified, disabled and
// number under the handle).
// pt-BR kept: the frozen fixture tests/fixtures/material3-mf4-before.json holds the Portuguese node and example names
// (EXCEPTIONS, L2_EXAMPLES): they are mapped to the English ones the library draws now (tests/support/material3OldNames.ts)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { drawIn, files } from '../support/material3Library';
import { currentExampleName, currentNodeName } from '../support/material3OldNames';
import { drawWithItems } from './material3Children';

const TOUCHED = [
  'surface',
  'scaffold',
  'text',
  'icon',
  'icon-button',
  'icon-toggle-button',
  'card',
  'button',
  'fab',
  'extended-fab',
  'chip',
  'bottom-sheet',
  'list-item',
  'pull-to-refresh',
  'snackbar',
  'tooltip',
  'switch',
  'slider',
  'text-field',
  'secure-text-field',
  'time-picker',
];

type Rec = [string, string, number, number, number, number];

/**
 * Where the change of the phase is the purpose (the list below is the acceptance exceptions): the scene of the other
 * nodes stays equal within ≤ 0.5 px. Shadow (two per level), inherited color, opaque disabled, justified and
 * `over` change no box; only the rounded gap and the number under the handle change nodes.
 */
const EXCEPTIONS = {
  // Rounded gap: the outline is a single node (`contorno`, with `stroke.gap`); `contorno (lados)` and
  // `trecho final` go away, `trecho inicial` becomes `recuo` (spacing only) and the border label gets its own name.
  'text-field': {
    rename: {
      'contorno (lados)': 'contorno',
      recuo: 'trecho inicial',
      'rótulo minimizado': 'rótulo',
    },
    drop: ['trecho final'],
  },
  'secure-text-field': {
    rename: {
      'contorno (lados)': 'contorno',
      recuo: 'trecho inicial',
      'rótulo minimizado': 'rótulo',
    },
    drop: ['trecho final'],
  },
  // Content slots (B1 of #5319): the card's texts sit in a `texts` frame next to the empty `content slot`; the list item
  // draws each slot with its default content (the `frame` and the `leading`/`trailing` `(default)` it wraps).
  'list-item': {
    rename: {},
    drop: ['leading', 'leading (default)', 'trailing', 'trailing (default)', 'frame'],
  },
  // Number under the handle: `valor selecionado` goes away and the copy of the numbers enters inside the `alça`.
  // C3 of #5493: the `body` and `display` frames wrap the same boxes, to lay the clock beside the display.
  'time-picker': { rename: {}, drop: ['valor selecionado', 'body', 'display'] },
  // MC5 (#1033): the rich tooltip moved from the Roboto 14/20 estimate (13, 9, 4 and 16 of padding) to the Compose
  // baseline distances (`baselinePadding`): the boxes of the title, the text and the action change place and the height
  // of the card with a title goes from 73 to 78 (`TooltipTest.kt` line 260: the text sits 24 below the END of the title
  // box, not its base). `material3Mc5GrupoA.test.ts` checks the positions; the `plain` one stays equal.
  tooltip: {
    rename: {},
    drop: [
      ...['rich', 'título', 'corpo', 'texto', 'ação', 'botão da ação', 'rótulo da ação'],
      // C4 of #5493: the rich action is a slot with a default frame.
      ...['action slot', 'action (default)', 'touch target (action)', 'frame'],
    ],
  },
  // MC5 (#1033, group C): the label and the `conteúdo` frame of the button, the extended-fab and the chip now hug the
  // height of the lines (`hug`, like the Compose `Row` with `defaultMinSize`) instead of filling the whole box: their box
  // shrinks and the chip hugs the width. The center of a one-line label stays the same (checked by
  // `material3Mc5GrupoC.test.ts`); the rest of the scene (container, icons, shadows) stays equal.
  button: { rename: {}, drop: ['conteúdo', 'rótulo'] },
  'extended-fab': { rename: {}, drop: ['conteúdo', 'texto'] },
  chip: { rename: {}, drop: ['conteúdo', 'rótulo'] },
  // L2 (#1078): no node exceeds the parent box (warning `content larger than the box`). The switch state layer went from
  // 40 to 32 (the rail height, in the `chave` frame) and, when pressed, the handle area grows from 24 to 28 to fit the 28 handle;
  // the rest of the scene (rail, travel, handle, icons) stays equal.
  // SL7 (#1080): the `thumbContent` slot (its box, the wrapper of the default content and the `thumb icon` frame) enter the
  // scene; the icons and the handle stay in the same place.
  switch: {
    rename: {},
    drop: ['estado', 'área da alça', 'thumb content', 'frame', 'thumb icon'],
  },
  // SL7 (#1080): the slots enter the scene as boxes (the Scaffold has no default content), the content slot was already there.
  scaffold: {
    rename: {},
    drop: ['top bar', 'bottom bar', 'floating action button', 'snackbar host'],
  },
  // SL7 (#1080): the `content` slot, the wrapper of the default content and the `items (default)` frame enter the scene; the
  // rows stay in the same place.
  // A6 of #5493: the rows are child markings, so the frame that stacked the table's rows (`itens`) goes with the slot.
  // C4 of #5493: `sheet body` clips the collapsed sheet, in the same box as before.
  'bottom-sheet': { rename: {}, drop: ['content', 'itens', 'sheet body'] },
  // C4 of #5493: slot wrappers around the actions.
  snackbar: {
    rename: {},
    drop: [
      'actions',
      'action slot',
      'action (default)',
      'dismissAction slot',
      'dismissAction (default)',
      'frame',
      'two lines',
    ],
  },
  // Card: the `recorte` frame (top corners of the media by the Card radius, even with the shadow widening the straight
  // clip of the root) wraps the `corpo`, in the same box as it; the rest of the scene stays equal (checked by
  // `material3CardMediaCorners.test.ts`).
  card: { rename: {}, drop: ['recorte', 'texts', 'content slot'] },
  // #5493: the icon is the default content of the `content` slot, in the same box.
  fab: { rename: {}, drop: ['content slot', 'frame', 'icon (default)'] },
} as Record<string, { rename: Record<string, string>; drop: string[] }>;

/**
 * L2 (#1078): examples whose values changed to fit the `size` box (the text, which exceeds the 32-high box) or that
 * were removed because the `size` cannot hold them (the `rich` tooltip, which measures from 28 to over 100 high at 24).
 */
const L2_EXAMPLES: Record<string, string[]> = {
  text: ['Título de tela', 'Parágrafo', 'Parágrafo justificado'],
  tooltip: ['Rich com título', 'Rich com ação'],
};

/** Number under the handle: the `handle` gets the copy of the numbers (`números sob a alça`) in place of the `valor selecionado`. */
const SKIP_CHILDREN = { 'time-picker': ['handle'] } as Record<string, string[]>;

/**
 * The text values the examples had when the frozen scene was recorded (Portuguese): the text width moves the boxes of the
 * label, the icon beside it and the tab, so the current scene is drawn with these values to compare against the fixture.
 * By component and example name (old). Only the fields the translation changed, only in the scenes that depend on the width.
 */
const RECORDED_VALUES: Record<string, Record<string, Record<string, unknown>>> = {
  button: {
    'Com ícone': { contentText: 'Adicionar' },
  },
  'extended-fab': {
    preview: { text: 'Criar' },
    Criar: { text: 'Criar' },
    'Mouse sobre': { text: 'Criar' },
    'Com foco': { text: 'Editar' },
  },
  snackbar: {
    'Com ação': { message: 'Mensagem arquivada', actionLabel: 'Desfazer' },
    'Com ação e fechar': { message: 'Sem conexão', actionLabel: 'Tentar de novo' },
  },
  tooltip: {
    Plain: { text: 'Adicionar aos favoritos' },
  },
  'text-field': {
    'Contornado com dica': {
      label: 'E-mail',
      placeholder: 'nome@exemplo.com',
      // C3 of #5493: the hint shows only with focus, as in Compose (same boxes as the recording's).
      interaction: 'focused',
    },
    'Em erro': { label: 'Senha', supportingText: 'Mínimo de 8 caracteres' },
    'Com foco': { label: 'E-mail', value: 'nome@exemplo.com' },
  },
  'secure-text-field': {
    'Contornado com texto': { label: 'Senha' },
    'Em erro': { label: 'Senha', supportingText: 'Senha incorreta' },
    'Mouse sobre': { label: 'Senha' },
  },
  'time-picker': {
    preview: { title: 'Selecionar horário' },
    'Relógio, horas': { title: 'Selecionar horário' },
    'Relógio, minutos em 12 horas': { title: 'Selecionar horário' },
    Campos: { title: 'Informe o horário' },
    '24 horas, campos': { title: 'Informe o horário' },
    '10:37 em 24 horas, minutos': { title: 'Selecionar horário' },
    '22:05 em 12 horas (PM)': { title: 'Selecionar horário' },
    'Mouse sobre': { title: 'Selecionar horário' },
    'Com foco': { title: 'Selecionar horário' },
    Pressionado: { title: 'Informe o horário' },
  },
};

function flatten(
  node: SceneNode,
  ox: number,
  oy: number,
  out: Rec[],
  skip: readonly string[],
): void {
  // A2 (#5441): the `visible` wrapper of a control with a 48 touch target is the old root: it records nothing and
  // its children keep the positions they had in the old root.
  if (node.name === 'visible' && 'children' in node) {
    for (const c of node.children) flatten(c, ox, oy, out, skip);
    return;
  }
  const x = ox + node.transform[4];
  const y = oy + node.transform[5];
  if (node.visible) out.push([node.type, node.name, x, y, node.width, node.height]);
  if ('children' in node && !skip.includes(node.name))
    for (const c of node.children) flatten(c, x, y, out, skip);
}

/** The scene recorded in the frozen fixture, with the Portuguese node names mapped to the current English ones. */
const translated = (id: string, recs: Rec[]): Rec[] =>
  recs.map((r): Rec => [
    r[0],
    withFillMax(currentNodeName(id, r[1])),
    r[2],
    r[3],
    r[4],
    r[5],
  ]);

/**
 * B1 of #5493: the width/height option `fill` is `fillMaxWidth`/`fillMaxHeight` now, and the name of the placeholder node
 * (`Surface · fill × fill`) prints the option, so the recorded `fill` is mapped per axis.
 */
const withFillMax = (name: string): string =>
  name.replace(
    /(\w+) × (\w+)$/,
    (_all, w: string, h: string) =>
      `${w === 'fill' ? 'fillMaxWidth' : w} × ${h === 'fill' ? 'fillMaxHeight' : h}`,
  );

/** A2 (#5441): the drawn height of each control that now lays out at 48, and whether a `visible` wrapper holds the old root. */
const TOUCH_TARGETS: Record<
  string,
  { visible: number; wrapped: boolean; sameWidth?: boolean }
> = {
  button: { visible: 40, wrapped: true },
  chip: { visible: 32, wrapped: true },
  'icon-button': { visible: 40, wrapped: true, sameWidth: true },
  'icon-toggle-button': { visible: 40, wrapped: true, sameWidth: true },
  switch: { visible: 32, wrapped: false },
};

/** The scene as the old root drew it: the root is the visible height and what was centered in 48 is moved back. */
function undoTouchTarget(id: string, recs: Rec[]): Rec[] {
  const t = TOUCH_TARGETS[id];
  if (t === undefined) return recs;
  const dy = (48 - t.visible) / 2;
  return recs.map((r, i): Rec =>
    i === 0
      ? [r[0], r[1], r[2], r[3], t.sameWidth ? t.visible : r[4], t.visible]
      : [r[0], r[1], r[2], t.wrapped ? r[3] : r[3] - dy, r[4], r[5]],
  );
}

function normalize(id: string, recs: Rec[]): Rec[] {
  const ex = EXCEPTIONS[id];
  if (ex === undefined) return recs;
  // the EXCEPTIONS are written with the names of the fixture: they follow the same mapping
  const drop = ex.drop.map((n) => currentNodeName(id, n));
  const rename = Object.fromEntries(
    Object.entries(ex.rename).map(([from, to]) => [
      currentNodeName(id, from),
      currentNodeName(id, to),
    ]),
  );
  return recs
    .filter((r) => !drop.includes(r[1]))
    .map((r): Rec => [r[0], rename[r[1]] ?? r[1], r[2], r[3], r[4], r[5]]);
}

/** The rows the recorded scenes of the bottom sheet had, now `list-item` children (A6 of #5493). */
const SHEET_ROWS = [
  { label: 'Favorites', icon: 'favorite' },
  { label: 'Edit', icon: 'edit' },
  { label: 'Settings', icon: 'settings' },
];
/** Of each row, what the recording has: the row, its icon (group and path) and its label (the list item's `title`). */
const ROW_NODES = ['item', 'title', 'icon-path', ...SHEET_ROWS.map((r) => r.icon)];

function sheetWithRows(values: Record<string, unknown>, mode: 'light' | 'dark'): Rec[] {
  const { root } = drawWithItems('bottom-sheet', { ...values, items: SHEET_ROWS }, mode, {
    width: 412,
    height: null,
  });
  const recs: Rec[] = [];
  for (const node of [root, ...root.children]) {
    if (node !== root && node.name !== 'item') {
      flatten(node, 0, 0, recs, []);
      continue;
    }
    if (node === root) {
      // The table drew at the component's 320; the marking hugs its rows now.
      recs.push([node.type, node.name, 0, 0, node.width, 320]);
      continue;
    }
    const row: Rec[] = [];
    flatten(node, 0, 0, row, []);
    recs.push(
      ...row
        .filter((r) => ROW_NODES.includes(r[1]))
        .map((r): Rec => [
          r[0],
          r[1] === 'title' ? 'label' : r[1],
          r[2],
          r[3],
          r[4],
          r[5],
        ]),
    );
  }
  return recs;
}

function sceneOf(
  catalog: ReturnType<typeof buildCatalog>,
  id: string,
): Record<string, Rec[]> {
  const entry = findEntry(catalog, id);
  const result: Record<string, Rec[]> = {};
  for (const mode of ['light', 'dark'] as const) {
    const cases: [string, Record<string, unknown>][] = [
      ['preview', entry?.previewValues ?? {}],
      ...(entry?.examples ?? [])
        .filter((e) => e.mode === 'values')
        .map((e): [string, Record<string, unknown>] => [e.name, e.values ?? {}]),
    ];
    for (const [name, current] of cases) {
      const recorded = Object.entries(RECORDED_VALUES[id] ?? {}).find(
        ([old]) => currentExampleName(id, old) === name,
      );
      const values = { ...current, ...recorded?.[1] };
      const recs: Rec[] = [];
      if (id === 'bottom-sheet') recs.push(...sheetWithRows(values, mode));
      else
        flatten(
          drawIn(catalog, entry!, values as never, mode).root,
          0,
          0,
          recs,
          SKIP_CHILDREN[id] ?? [],
        );
      result[`${id}|${mode}|${name}`] = normalize(id, undoTouchTarget(id, recs));
    }
  }
  return result;
}

const FIXTURE = join(__dirname, '../fixtures/material3-mf4-before.json');
const TOLERANCE = 0.5;

/** Differences between the scene from before and the current one: an extra or missing node, or a box outside the tolerance. */
function diffScene(before: Rec[], now: Rec[]): string[] {
  const out: string[] = [];
  if (before.length !== now.length) out.push(`nodes: ${before.length} → ${now.length}`);
  const byName = new Map<string, Rec[]>();
  for (const r of now) byName.set(r[1], [...(byName.get(r[1]) ?? []), r]);
  const used = new Map<string, number>();
  for (const b of before) {
    const list = byName.get(b[1]) ?? [];
    const at = used.get(b[1]) ?? 0;
    used.set(b[1], at + 1);
    const n = list[at];
    if (n === undefined) {
      out.push(`gone: ${b[1]}`);
      continue;
    }
    for (let k = 2; k < 6; k++)
      if (Math.abs((b[k] as number) - (n[k] as number)) > TOLERANCE)
        out.push(`${b[1]}: ${b.slice(2).join(',')} → ${n.slice(2).join(',')}`);
  }
  return out;
}

/**
 * C3 of #5493 (decision 29): the secure field draws one bullet per character of `initialText` in place of the single node
 * of eight bullets, so both sides are compared without the typed text (material3NoticesInputs covers it).
 */
const withoutTypedText = (id: string, recs: Rec[]): Rec[] =>
  id === 'secure-text-field'
    ? recs.filter((r) => !/^(value|bullets|bullet cell|bullet)$/.test(r[1]))
    : recs;

/**
 * C3 of #5493: the hint sits in the row of the typed text, between the prefix and the suffix, so a focused empty field
 * draws that row around it; the hint keeps its box.
 */
const withoutHintRow = (id: string, example: string, recs: Rec[]): Rec[] =>
  id === 'text-field' && currentExampleName(id, example) === 'Outlined with hint'
    ? recs.filter((r) => r[1] !== 'value (clip)')
    : recs;

describe('MF4: scene regression of the touched types', () => {
  const catalog = buildCatalog(files);
  const before = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<string, Rec[]>;
  it.each(TOUCHED)(
    '%s: the examples scene stays equal within ≤ 0.5 px per node, except the exceptions',
    (id) => {
      const now = sceneOf(catalog, id);
      const keys = Object.keys(before).filter(
        (k) => k.startsWith(`${id}|`) && !L2_EXAMPLES[id]?.includes(k.split('|')[2]!),
      );
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        const [kid, mode, example] = key.split('|') as [string, string, string];
        const nowKey = `${kid}|${mode}|${currentExampleName(id, example)}`;
        expect(now[nowKey], nowKey).toBeDefined();
        expect(
          diffScene(
            withoutHintRow(
              id,
              example,
              withoutTypedText(id, normalize(id, translated(id, before[key]!))),
            ),
            withoutHintRow(id, example, withoutTypedText(id, now[nowKey]!)),
          ),
          key,
        ).toEqual([]);
      }
    },
  );
});
