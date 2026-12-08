import JSZip from 'jszip';
import {
  addBackgroundContainer,
  addComponentMarking,
  addTableRow,
  applySpecialization,
  approximateMeasurer,
  loadSpecComponents,
  parseSpec,
  serialize,
  setTableCell,
  specFiles,
  type ComponentCatalog,
} from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';

// "Nested lists" project of NT7 (#4119): a product variations component (the issue's SDUI payload: a section per
// variation, each with its options, `state` an `enum` at the second level) applied to one marking, with the
// section "Color" holding two options and the section "Size" one option whose required `value` is empty (a pending
// item on a level-2 cell). The component draws a `repeat` inside a `repeat`, so a nested edit redraws the canvas.

const NOW = '2026-12-08T12:00:00.000Z';
const SPEC_ID = 'nested-lists';
const SPEC_FILE = `specs/${SPEC_ID}/${SPEC_ID}.spec.json`;
const COMPONENT_FILE = `specs/${SPEC_ID}/components/variations.json`;

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 34,
  id: SPEC_ID,
  name: 'Nested lists',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'Interface',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'variations',
          name: 'Variations',
          component: 'components/variations.json',
          fields: [
            {
              key: 'state',
              type: 'enum',
              options: ['enabled', 'disabled'],
              default: 'enabled',
            },
            {
              key: 'variations',
              label: 'Variations',
              type: 'table',
              rowLabel: 'section',
              columns: [
                { key: 'section', label: 'Section', type: 'string' },
                {
                  key: 'options',
                  label: 'Options',
                  type: 'table',
                  rowLabel: 'value',
                  columns: [
                    { key: 'value', label: 'Value', type: 'string', required: true },
                    {
                      key: 'state',
                      label: 'State',
                      type: 'enum',
                      options: ['available', 'selected', 'unavailable'],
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

const text = (field: string, size: number, weight: number) => ({
  type: 'text',
  text: { $field: field },
  font: { size, weight, lineHeight: size + 4 },
  color: '#1D1B20',
  width: 'hug',
});

const COMPONENT = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'variations',
  name: 'Variations',
  size: { width: 280, height: 200 },
  sizing: { width: 'fill', height: 'hug' },
  preview: {
    state: 'enabled',
    variations: [{ section: 'Color', options: [{ value: 'Black', state: 'selected' }] }],
  },
  template: {
    type: 'frame',
    layout: { type: 'column', gap: 8, padding: 12 },
    fill: '#FFFFFF',
    children: [
      {
        type: 'repeat',
        name: 'variations',
        field: 'variations',
        direction: 'column',
        gap: 8,
        template: {
          type: 'frame',
          layout: { type: 'column', gap: 4 },
          width: 'fill',
          children: [
            text('section', 14, 700),
            {
              type: 'repeat',
              name: 'options',
              field: 'options',
              direction: 'column',
              gap: 4,
              template: {
                type: 'frame',
                layout: { type: 'row', padding: 6 },
                width: 'fill',
                cornerRadius: 4,
                fill: {
                  $switch: 'state',
                  cases: { selected: '#6750A4' },
                  default: '#E7E0EC',
                },
                children: [text('value', 12, 400)],
              },
            },
          ],
        },
      },
    ],
  },
};

/** The catalog of the library (the component loaded from its file text). */
function catalogOf(): ComponentCatalog {
  const parsed = parseSpec(SPEC);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const loaded = loadSpecComponents(parsed.spec, SPEC_FILE, 1, (path) =>
    path === COMPONENT_FILE ? JSON.stringify(COMPONENT) : undefined,
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}

/** Project zip: a screen with the variations component. */
export async function nestedListsZip(): Promise<Buffer> {
  const parsed = parseSpec(SPEC);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = projectWithLayer({
    id: '00000000-0000-4000-8000-0000000007e2',
    name: 'Nested lists',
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
  p = addComponentMarking(
    p,
    catalogOf(),
    {
      markingId: 'M1',
      annotationId: 'A1',
      containerId: 'B1',
      parentId: null,
      specId: SPEC_ID,
      typeId: 'variations',
      rect: { x: 20, y: 40, width: 300, height: 160 },
    },
    approximateMeasurer,
  );
  const color = { rowId: 'V1', column: 'options' };
  const size = { rowId: 'V2', column: 'options' };
  p = addTableRow(p, 'A1', 'variations', 'V1');
  p = setTableCell(p, 'A1', 'variations', 'V1', 'section', 'Color');
  p = addTableRow(p, 'A1', 'variations', 'V2');
  p = setTableCell(p, 'A1', 'variations', 'V2', 'section', 'Size');
  for (const [id, parent, value, state] of [
    ['O1', color, 'Black', 'selected'],
    ['O2', color, 'White', 'available'],
    ['O3', size, '', 'available'],
  ] as const) {
    p = addTableRow(p, 'A1', 'variations', id, parent);
    if (value !== '') p = setTableCell(p, 'A1', 'variations', id, 'value', value);
    p = setTableCell(p, 'A1', 'variations', id, 'state', state);
  }
  const zip = new JSZip();
  const opts = { date: new Date(NOW), compression: 'DEFLATE' as const };
  zip.file('mapping.json', serialize(p), opts);
  for (const [path, body] of specFiles(p)) zip.file(path, body, opts);
  zip.file(COMPONENT_FILE, JSON.stringify(COMPONENT, null, 2), opts);
  return zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}
