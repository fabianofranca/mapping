import JSZip from 'jszip';
import {
  addBackgroundContainer,
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpec,
  serialize,
  setTableCells,
  specFiles,
} from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';

// "Object columns" project of OB7 (#4581 of #4557): a `list` type whose `items` table has a `price` object column
// (`amount` required, `currency`) and a `filters` object column that holds a table `chips`, on one marking. "Hat" is
// complete (two chips); "Cap" has no price (a pending subfield inside its row).

const NOW = '2026-12-09T12:00:00.000Z';
const SPEC_ID = 'object-table';

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 35,
  id: SPEC_ID,
  name: 'Object table',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'Interface',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'list',
          name: 'List',
          fields: [
            {
              key: 'items',
              type: 'table',
              rowLabel: 'name',
              columns: [
                { key: 'name', type: 'string' },
                {
                  key: 'price',
                  type: 'object',
                  fields: [
                    { key: 'amount', type: 'number', required: true },
                    {
                      key: 'currency',
                      type: 'enum',
                      options: ['usd', 'eur'],
                      default: 'usd',
                    },
                  ],
                },
                {
                  key: 'filters',
                  type: 'object',
                  fields: [
                    {
                      key: 'chips',
                      type: 'table',
                      rowLabel: 'label',
                      columns: [{ key: 'label', type: 'string' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

/** Project zip: a screen with one `list` annotation holding the rows "Hat" and "Cap". */
export async function objectTableZip(): Promise<Buffer> {
  const parsed = parseSpec(SPEC);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = projectWithLayer({
    id: '00000000-0000-4000-8000-0000000007e4',
    name: 'Object table',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Free', color: '#1e88e5' },
    firstPage: { id: 'PG1', name: 'Page 1' },
  });
  p = applySpecialization(p, parsed.spec, {
    newId: () => 'LS1',
    packageSpecName: `${SPEC_ID}.spec.json`,
  });
  p = addBackgroundContainer(p, {
    id: 'B1',
    name: 'Screen',
    width: 360,
    height: 640,
    background: '#F5F5F5',
    center: { x: 180, y: 320 },
  });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'B1',
    rect: { x: 20, y: 40, width: 120, height: 120 },
    name: 'Catalog',
  });
  const layerId = p.layers.find((l) => l.spec?.layerId === 'ui')!.id;
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId,
    type: { specId: SPEC_ID, typeId: 'list' },
  });
  p = addTableRow(p, 'A1', 'items', 'R1');
  p = setTableCells(p, 'A1', 'items', 'R1', { name: 'Hat', 'price.amount': 3 });
  p = addTableRow(p, 'A1', 'items', 'C1', { rowId: 'R1', column: 'filters.chips' });
  p = setTableCells(p, 'A1', 'items', 'C1', { label: 'new' });
  p = addTableRow(p, 'A1', 'items', 'C2', { rowId: 'R1', column: 'filters.chips' });
  p = setTableCells(p, 'A1', 'items', 'C2', { label: 'sale' });
  p = addTableRow(p, 'A1', 'items', 'R2');
  p = setTableCells(p, 'A1', 'items', 'R2', { name: 'Cap' });
  const zip = new JSZip();
  const opts = { date: new Date(NOW), compression: 'DEFLATE' as const };
  zip.file('mapping.json', serialize(p), opts);
  for (const [path, body] of specFiles(p)) zip.file(path, body, opts);
  return zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}
