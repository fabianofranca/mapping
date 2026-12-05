import {
  addContainer,
  addLayer,
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpec,
  setTableCell,
  type Project,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { layerOf } from '../model/specFixtures';

// A type with two `table` fields for the Details summary and #3086 tests: `items` is always
// visible (its rows are named by `name`); `extras` is hidden until `mode` is `on`.

const spec = {
  format: 'mapping-spec',
  formatVersion: 26,
  id: 'tsum',
  name: 'Summary',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#112233',
      annotationTypes: [
        {
          id: 'box',
          name: 'Box',
          fields: [
            {
              key: 'mode',
              label: 'Mode',
              type: 'enum',
              options: ['off', 'on'],
              default: 'off',
            },
            {
              key: 'items',
              label: 'Items',
              type: 'table',
              rowLabel: 'name',
              columns: [
                { key: 'name', label: 'Name', type: 'string', required: true },
                { key: 'note', label: 'Note', type: 'string' },
              ],
            },
            {
              key: 'extras',
              label: 'Extras',
              type: 'table',
              rowLabel: 'name',
              visibleWhen: { mode: 'on' },
              columns: [{ key: 'name', label: 'Name', type: 'string', required: true }],
            },
          ],
        },
      ],
    },
  ],
};

export interface SummaryRows {
  /** The names of the `items` rows; `''` leaves the (required) name empty. */
  readonly items?: readonly string[];
  /** The names of the `extras` rows. */
  readonly extras?: readonly string[];
}

/** One marking `M1` with the annotation `A1` of the type above and the given rows (ids `r1`…). */
export function summaryProject(rows: SummaryRows = {}): Project {
  const parsed = parseSpec(spec);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed));
  let p = emptyProject();
  p = addLayer(p, { id: 'LM', name: 'Model', color: '#757575' });
  p = applySpecialization(p, parsed.spec, { newId: () => 'LU' });
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 500, height: 500 });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 10, y: 10, width: 100, height: 100 },
    name: 'One',
  });
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: layerOf(p, 'tsum', 'ui'),
    type: { specId: 'tsum', typeId: 'box' },
  });
  for (const key of ['items', 'extras'] as const) {
    (rows[key] ?? []).forEach((name, index) => {
      const rowId = `${key === 'items' ? 'r' : 'x'}${index + 1}`;
      p = addTableRow(p, 'A1', key, rowId);
      if (name !== '') p = setTableCell(p, 'A1', key, rowId, 'name', name);
    });
  }
  return p;
}
