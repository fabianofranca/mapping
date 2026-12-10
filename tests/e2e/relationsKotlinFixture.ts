import JSZip from 'jszip';
import {
  addBackgroundContainer,
  addComponentMarking,
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  approximateMeasurer,
  createArrow,
  loadSpecComponents,
  serialize,
  setFieldValue,
  setTableCell,
  specFiles,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';
import { loadKotlinSpec, packageTexts } from './suggestionsKotlinFixture';

// Relation arrows stage (delivery #4300, A3): the "Kotlin Relations" project (Kotlin library applied, twelve
// cards and the six Relation arrows) for script R100. The zip comes from here (`scripts/relationsKotlin.mjs`) and
// the test `tests/examples/relationsKotlin.test.ts` checks that `examples/relations-kotlin.zip` is up to date.

export const NOW = '2026-12-09T12:00:00.000Z';
/** Fixed date on the zip entries: the same content always generates the same bytes. */
const ENTRY_DATE = new Date('2026-12-09T00:00:00Z');

interface Card {
  readonly key: string;
  readonly name: string;
  readonly typeId: string;
  /** Property rows (name, type) of the card. */
  readonly properties: readonly (readonly [string, string])[];
}

/** The six pairs of the concept: each row has the `from` card on the left and the `to` card on the right. */
export const CARDS: readonly Card[] = [
  { key: 'success', name: 'Success', typeId: 'data-class', properties: [['value', 'T']] },
  { key: 'result', name: 'Result', typeId: 'sealed-class', properties: [] },
  { key: 'repoImpl', name: 'UserRepositoryImpl', typeId: 'class', properties: [] },
  { key: 'repo', name: 'UserRepository', typeId: 'interface', properties: [] },
  {
    key: 'order',
    name: 'Order',
    typeId: 'class',
    properties: [['items', 'List<OrderItem>']],
  },
  {
    key: 'item',
    name: 'OrderItem',
    typeId: 'data-class',
    properties: [['sku', 'String']],
  },
  {
    key: 'team',
    name: 'Team',
    typeId: 'class',
    properties: [['players', 'List<Player>']],
  },
  {
    key: 'player',
    name: 'Player',
    typeId: 'data-class',
    properties: [['name', 'String']],
  },
  {
    key: 'invoice',
    name: 'Invoice',
    typeId: 'data-class',
    properties: [['customer', 'Customer']],
  },
  {
    key: 'customer',
    name: 'Customer',
    typeId: 'data-class',
    properties: [['id', 'Long']],
  },
  {
    key: 'checkout',
    name: 'CheckoutUseCase',
    typeId: 'class',
    properties: [['gateway', 'PaymentGateway']],
  },
  { key: 'gateway', name: 'PaymentGateway', typeId: 'interface', properties: [] },
];

interface ArrowSpec {
  readonly from: string;
  readonly to: string;
  readonly kind: string;
  /** The arrow's name, by the convention of `docs/relation.md`. */
  readonly label: string;
  /** The look in `light` mode (the library's tokens). */
  readonly look: {
    readonly line: string;
    readonly start: string;
    readonly end: string;
    readonly color: string;
  };
}

export const ARROWS: readonly ArrowSpec[] = [
  {
    from: 'Success',
    to: 'Result',
    kind: 'extends',
    label: 'extends',
    look: { line: 'solid', start: 'none', end: 'hollow-triangle', color: '#E5484D' },
  },
  {
    from: 'UserRepositoryImpl',
    to: 'UserRepository',
    kind: 'implements',
    label: 'implements',
    look: { line: 'dashed', start: 'none', end: 'hollow-triangle', color: '#E5484D' },
  },
  {
    from: 'Order',
    to: 'OrderItem',
    kind: 'composition',
    label: 'items · 1..*',
    look: { line: 'solid', start: 'diamond', end: 'open-arrow', color: '#7F52FF' },
  },
  {
    from: 'Team',
    to: 'Player',
    kind: 'aggregation',
    label: 'players · 0..*',
    look: { line: 'solid', start: 'hollow-diamond', end: 'open-arrow', color: '#7F52FF' },
  },
  {
    from: 'Invoice',
    to: 'Customer',
    kind: 'association',
    label: 'customer · 1',
    look: { line: 'solid', start: 'dot', end: 'open-arrow', color: '#64748B' },
  },
  {
    from: 'CheckoutUseCase',
    to: 'PaymentGateway',
    kind: 'dependency',
    label: 'uses',
    look: { line: 'dashed', start: 'dot', end: 'open-arrow', color: '#64748B' },
  },
];

const COLUMN_X = [260, 820] as const;
const ROW_Y = (row: number): number => 170 + row * 230;

const markingIdOf = (card: Card): string => `M_${card.key.toUpperCase()}`;
const annotationIdOf = (card: Card): string => `A_${card.key.toUpperCase()}`;

/** The project: a plain container, the applied Kotlin library, twelve cards and six Relation arrows. */
export function project(): Project {
  const spec = loadKotlinSpec();
  const texts = packageTexts();
  let n = 0;
  let p = projectWithLayer({
    id: '00000000-0000-4000-8000-000000000100',
    name: 'Kotlin Relations',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Notes', color: '#1e88e5' },
    firstPage: { id: 'PG1', name: 'Page 1' },
  });
  p = applySpecialization(p, spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'kotlin.spec.json',
  });
  p = addBackgroundContainer(p, {
    id: 'C1',
    width: 1080,
    height: 1420,
    background: { $token: 'surface' },
  });
  const catalog: ComponentCatalog = new Map([
    [
      spec.id,
      loadSpecComponents(
        spec,
        `specs/${spec.id}/kotlin.spec.json`,
        spec.version,
        (path) => texts.get(path.replace(`specs/${spec.id}/`, '')),
      ),
    ],
  ]);
  CARDS.forEach((card, i) => {
    const annotationId = annotationIdOf(card);
    p = addComponentMarking(
      p,
      catalog,
      {
        markingId: markingIdOf(card),
        annotationId,
        containerId: 'C1',
        parentId: null,
        specId: 'kotlin',
        typeId: card.typeId,
        center: { x: COLUMN_X[i % 2] ?? 0, y: ROW_Y(Math.floor(i / 2)) },
        preview: 'required',
      },
      approximateMeasurer,
    );
    p = setFieldValue(p, annotationId, 'name', card.name);
    p = setFieldValue(p, annotationId, 'package', 'com.app.domain');
    card.properties.forEach(([name, type], row) => {
      const rowId = `${card.key}-p${row + 1}`;
      p = addTableRow(p, annotationId, 'properties', rowId);
      p = setTableCell(p, annotationId, 'properties', rowId, 'name', name);
      p = setTableCell(p, annotationId, 'properties', rowId, 'type', type);
    });
  });
  const layer = p.layers.find(
    (l) => l.spec?.specId === 'kotlin' && l.spec.layerId === 'kotlin-classes',
  );
  if (layer === undefined) throw new Error('the Kotlin classes layer is missing');
  const byName = new Map(CARDS.map((c) => [c.name, c]));
  ARROWS.forEach((arrow, i) => {
    const from = byName.get(arrow.from);
    const to = byName.get(arrow.to);
    if (from === undefined || to === undefined) throw new Error(arrow.label);
    const arrowId = `AR${i + 1}`;
    p = createArrow(p, {
      id: arrowId,
      from: markingIdOf(from),
      to: markingIdOf(to),
      style: 'straight',
      name: arrow.label,
    });
    p = addTypedAnnotation(p, {
      id: `REL${i + 1}`,
      markingId: arrowId,
      layerId: layer.id,
      type: { specId: 'kotlin', typeId: 'relation' },
    });
    p = setFieldValue(p, `REL${i + 1}`, 'kind', arrow.kind);
  });
  return p;
}

/** The zip files: `mapping.json` and `specs/` with the Kotlin package (the container has no image file). */
export function files(): Map<string, string | Buffer> {
  const out = new Map<string, string | Buffer>();
  const p = project();
  out.set('mapping.json', serialize(p));
  for (const [path, text] of specFiles(p)) out.set(path, text);
  for (const [path, text] of packageTexts()) {
    const target = `specs/kotlin/${path}`;
    if (!out.has(target)) out.set(target, text);
  }
  return out;
}

/** The bytes of `examples/relations-kotlin.zip` (deterministic). */
export async function relationsZip(): Promise<Buffer> {
  const all = files();
  const zip = new JSZip();
  for (const path of [...all.keys()].sort()) {
    zip.file(path, all.get(path) ?? '', {
      createFolders: false,
      date: ENTRY_DATE,
    });
  }
  return zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}
