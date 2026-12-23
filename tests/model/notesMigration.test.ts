// Notes library v8 (stage #3136, MZ5): the Portuguese ids became English (decision 28) and the migrations of
// every earlier version 1..7 now carry the type, field and value renames next to the older `tabela` → `note` one.
// Updating a project keeps every value under the new key and value, in one undo entry, with no loss and no
// pending item. The frozen copies in `tests/model/fixtures/notas-v<n>.spec.json` are old data: the Portuguese
// ids stay, and the projects here hold them under the specialization id `notes` (what `renameSpecialization`
// leaves before the update).
import { describe, expect, it } from 'vitest';
import { NOTES_FILES, NOTES_ID, NOTES_SPEC_FILE } from '../../libraries/notes';
import {
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  missingMigrations,
  parseSpecText,
  setFieldValue,
  setTableCell,
  specializationUpdateImpact,
  updateSpecialization,
  type Project,
  type Spec,
} from '../../src/model';
import { createProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import { emptyProject } from './fixtures';
import { frozenNotesSpec } from './notesFixtures';

function load(text: string): Spec {
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

const current = load(NOTES_FILES.get(NOTES_SPEC_FILE) ?? '');
const v7 = frozenNotesSpec(7);
const v6 = frozenNotesSpec(6);
const v5 = frozenNotesSpec(5);
const v4 = frozenNotesSpec(4);

/** The history before the repository's shallow history: version 5 minus what each step added. */
function without(spec: Spec, version: number, ...types: string[]): Spec {
  return {
    ...spec,
    version,
    layers: spec.layers.map((layer) => ({
      ...layer,
      annotationTypes: layer.annotationTypes.filter((t) => !types.includes(t.id)),
    })),
  };
}

const HISTORY: readonly [number, Spec][] = [
  [1, without(v5, 1, 'tabela', 'texto')],
  [2, without(v5, 2, 'texto')],
  [3, { ...without(v4, 3) }],
  [4, v4],
  [5, v5],
  [6, v6],
  [7, v7],
];

describe('the migrations of the notes library v14', () => {
  it('is version 14, with one entry from each earlier version 1..7 (to 10), 10..12 (to 13) and 13 (to 14)', () => {
    expect(current.version).toBe(14);
    expect(current.migrations?.map((m) => [m.from, m.to])).toEqual([
      ...[1, 2, 3, 4, 5, 6, 7].map((from) => [from, 10]),
      ...[10, 11, 12].map((from) => [from, 13]),
      [13, 14],
    ]);
  });

  it('carries the tabela → note step in versions 2 to 5, the ones that had a table', () => {
    const tableStep = { op: 'rename-type', from: 'tabela', to: 'note' };
    for (const entry of current.migrations ?? []) {
      const has = entry.steps.some(
        (step) => JSON.stringify(step) === JSON.stringify(tableStep),
      );
      expect(has, `from ${entry.from}`).toBe(entry.from >= 2 && entry.from <= 5);
    }
  });

  it('renames every type, field and enum value of decision 28 (from version 7)', () => {
    const entry = current.migrations?.find((m) => m.from === 7);
    const ops = (entry?.steps ?? []).map((step) => JSON.stringify(step));
    const want = [
      { op: 'rename-type', from: 'nota', to: 'note' },
      { op: 'rename-type', from: 'texto', to: 'text' },
      { op: 'rename-type', from: 'moldura', to: 'frame' },
      { op: 'rename-type', from: 'colchete', to: 'bracket' },
      { op: 'rename-type', from: 'linha', to: 'line' },
      { op: 'rename-field', type: 'note', from: 'titulo', to: 'title' },
      { op: 'rename-field', type: 'note', from: 'linhas', to: 'rows' },
      { op: 'rename-field', type: 'note', from: 'rows.chave', to: 'rows.key' },
      { op: 'rename-field', type: 'note', from: 'rows.valor', to: 'rows.value' },
      { op: 'rename-field', type: 'note', from: 'textoDepois', to: 'textAfter' },
      { op: 'rename-field', type: 'text', from: 'largura', to: 'width' },
      { op: 'map-values', type: 'text', field: 'width', values: { fixa: 'fixed' } },
      { op: 'rename-field', type: 'bracket', from: 'aberto', to: 'open' },
      {
        op: 'map-values',
        type: 'bracket',
        field: 'open',
        values: {
          direita: 'right',
          esquerda: 'left',
          baixo: 'bottom',
          cima: 'top',
        },
      },
      { op: 'rename-field', type: 'line', from: 'orientacao', to: 'orientation' },
    ];
    for (const step of want)
      expect(ops, JSON.stringify(step)).toContain(JSON.stringify(step));
  });

  it.each(HISTORY)('version %i: no missing migration to version 14', (version, spec) => {
    expect(spec.version).toBe(version);
    expect(missingMigrations(spec, current)).toEqual([]);
  });
});

/** An old annotation: its type and values (table rows as `[id, key, value]` under `rows`), and what it becomes. */
interface Old {
  readonly id: string;
  readonly type: string;
  readonly values: Readonly<Record<string, string | number>>;
  readonly rows?: readonly (readonly [string, string, string])[];
  readonly becomes: string;
  readonly expected: Readonly<Record<string, unknown>>;
}

const CHECKOUT_ROWS = [
  ['R1', 'source', 'cart'],
  ['R2', 'total', '149.90'],
] as const;
const CHECKOUT_NEW = [
  { _id: 'R1', key: 'source', value: 'cart' },
  { _id: 'R2', key: 'total', value: '149.90' },
];

const TABLE: Old = {
  id: 'AT1',
  type: 'tabela',
  values: { titulo: 'checkout_started' },
  rows: CHECKOUT_ROWS,
  becomes: 'note',
  expected: { title: 'checkout_started', rows: CHECKOUT_NEW },
};
const PLAIN_NOTE: Old = {
  id: 'AN1',
  type: 'nota',
  values: { titulo: 'Limit', texto: 'Only sign up with an approved limit.' },
  becomes: 'note',
  expected: { title: 'Limit', text: 'Only sign up with an approved limit.' },
};
const FULL_NOTE: Old = {
  id: 'AN2',
  type: 'nota',
  values: {
    titulo: 'Event',
    texto: 'Sent once.',
    textoDepois: 'See the tracking plan.',
    cor: 'blue',
  },
  rows: CHECKOUT_ROWS,
  becomes: 'note',
  expected: {
    title: 'Event',
    text: 'Sent once.',
    rows: CHECKOUT_NEW,
    details: 'See the tracking plan.',
    color: '#D6E8FF',
  },
};
const TEXT_V5: Old = {
  id: 'AX1',
  type: 'texto',
  values: {
    texto: 'enabled',
    tamanho: 12,
    peso: 'bold',
    cor: '#49454F',
    largura: 'fixa',
  },
  becomes: 'text',
  expected: {
    text: 'enabled',
    size: 12,
    weight: 'bold',
    color: '#49454F',
    width: 'fixed',
  },
};
const TEXT_V6: Old = {
  id: 'AX2',
  type: 'texto',
  values: {
    texto: 'Centered',
    tamanho: 16,
    peso: 'semibold',
    cor: 'on-surface',
    largura: 'fixa',
    familia: 'Roboto Mono',
    alinhamento: 'center',
  },
  becomes: 'text',
  expected: {
    text: 'Centered',
    size: 16,
    weight: 'semibold',
    color: 'on-surface',
    width: 'fixed',
    family: 'Roboto Mono',
    align: 'center',
  },
};
const TEXT_AUTO: Old = {
  id: 'AX3',
  type: 'texto',
  values: { texto: 'Auto', largura: 'auto' },
  becomes: 'text',
  expected: { text: 'Auto', width: 'auto' },
};
const FRAME: Old = {
  id: 'AD1',
  type: 'moldura',
  values: {
    cor: '#79747E',
    espessura: 2,
    estilo: 'tracejado',
    raio: 8,
    fundo: '#E8F0FE',
  },
  becomes: 'frame',
  expected: {
    color: '#79747E',
    thickness: 2,
    style: 'dashed',
    radius: 8,
    fill: '#E8F0FE',
  },
};
const BRACKETS: readonly Old[] = (
  [
    ['direita', 'right', 'solido', 'solid'],
    ['esquerda', 'left', 'tracejado', 'dashed'],
    ['baixo', 'bottom', 'solido', 'solid'],
    ['cima', 'top', 'tracejado', 'dashed'],
  ] as const
).map(([aberto, open, estilo, style], i) => ({
  id: `AB${i}`,
  type: 'colchete',
  values: { aberto, estilo, espessura: 2, cor: 'outline' },
  becomes: 'bracket',
  expected: { open, style, thickness: 2, color: 'outline' },
}));
const LINES: readonly Old[] = [
  {
    id: 'AL1',
    type: 'linha',
    values: { orientacao: 'vertical', estilo: 'tracejado', espessura: 3 },
    becomes: 'line',
    expected: { orientation: 'vertical', style: 'dashed', thickness: 3 },
  },
  {
    id: 'AL2',
    type: 'linha',
    values: { orientacao: 'horizontal', estilo: 'solido', cor: '#FF0000' },
    becomes: 'line',
    expected: { orientation: 'horizontal', style: 'solid', color: '#FF0000' },
  },
];

/** The values that hold something: an empty field is `null` after a rename and carries nothing. */
function filled(
  values: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values ?? {}).filter(([, v]) => v !== null));
}

/** A project at `spec` (the old library under the id `notes`) holding `olds`, one floating marking each. */
function oldProject(spec: Spec, olds: readonly Old[]): Project {
  let p = applySpecialization(emptyProject(), spec, { newId: () => 'LN' });
  olds.forEach((old, i) => {
    const marking = `M${old.id}`;
    p = createMarking(p, {
      id: marking,
      containerId: null,
      rect: { x: i * 260, y: 0, width: 240, height: 120 },
      floating: old.type === 'nota' || old.type === 'tabela',
    });
    p = addTypedAnnotation(p, {
      id: old.id,
      markingId: marking,
      layerId: 'LN',
      type: { specId: NOTES_ID, typeId: old.type },
    });
    for (const [key, value] of Object.entries(old.values)) {
      p = setFieldValue(p, old.id, key, value);
    }
    for (const [rowId, key, value] of old.rows ?? []) {
      p = addTableRow(p, old.id, 'linhas', rowId);
      p = setTableCell(p, old.id, 'linhas', rowId, 'chave', key);
      p = setTableCell(p, old.id, 'linhas', rowId, 'valor', value);
    }
  });
  return p;
}

const CASES: readonly [string, Spec, readonly Old[]][] = [
  ['v4 (fixture)', v4, [TABLE, PLAIN_NOTE]],
  ['v5 (a table and a text)', v5, [TABLE, PLAIN_NOTE, TEXT_V5, TEXT_AUTO]],
  [
    'v6 (a full note, family and alignment)',
    v6,
    [FULL_NOTE, TEXT_V5, TEXT_V6, TEXT_AUTO],
  ],
  [
    'v7 (a frame, brackets and lines)',
    v7,
    [FULL_NOTE, TEXT_V6, FRAME, ...BRACKETS, ...LINES],
  ],
];

describe.each(CASES)('updating a %s project to notes v14', (_name, spec, olds) => {
  const before = oldProject(spec, olds);

  it('is not additive, has no missing migration, no loss and no pending item', () => {
    const impact = specializationUpdateImpact(before, current);
    expect(impact.additive).toBe(false);
    expect(impact.missingMigrations).toEqual([]);
    expect(impact.losses).toEqual([]);
    expect(impact.pending).toEqual([]);
  });

  it('moves every annotation to the English type and keeps every value under the new key and value', () => {
    const after = updateSpecialization(before, current, { newId: () => 'X' });
    expect(after.specializations[0]).toMatchObject({ id: NOTES_ID, version: 14 });
    for (const old of olds) {
      const annotation = after.annotations.find((a) => a.id === old.id)!;
      expect(annotation.type, old.id).toEqual({ specId: NOTES_ID, typeId: old.becomes });
      expect(filled(annotation.values), old.id).toEqual(old.expected);
      expect(annotation.layerId, old.id).toBe(
        before.annotations.find((a) => a.id === old.id)!.layerId,
      );
    }
    // The markings are not touched, and neither is the input project.
    expect(after.markings).toEqual(before.markings);
    expect(before.annotations.find((a) => a.id === olds[0]!.id)?.type?.typeId).toBe(
      olds[0]!.type,
    );
  });

  it('is one undo entry through the store', () => {
    const store = createProjectStore({ now: () => '2026-10-01T00:00:00.000Z' });
    const actions = createProjectActions(store, { newId: () => 'X' });
    store.load(before);
    actions.updateSpecialization(current);
    const first = olds[0]!;
    const typeOf = () =>
      (store.project.value as Project).annotations.find((a) => a.id === first.id)?.type
        ?.typeId;
    expect(typeOf()).toBe(first.becomes);
    expect(store.undo()).toBe(true);
    expect(typeOf()).toBe(first.type);
    expect(store.undo()).toBe(false);
    expect(store.redo()).toBe(true);
    expect(typeOf()).toBe(first.becomes);
  });
});
