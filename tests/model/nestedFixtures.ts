// Fixtures of nested rows (stage #4119, NT2): a `nested` specialization (`formatVersion` 34) with the `picker` type
// (`variations` → `options` → `extras`, three levels; the `options` rows are `ref` targets by their own `rowLabel`)
// and the `chooser` type (a `ref` field and a `ref` column that accept the `option` tag), and the project that
// applies it, with two variations, each with options.
import {
  addContainer,
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpec,
  setTableCell,
  type Project,
  type Spec,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { idGen } from './specFixtures';

export type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function nestedSpec(edit: (raw: Raw) => void = () => undefined): Spec {
  const raw: Raw = {
    format: 'mapping-spec',
    formatVersion: 34,
    id: 'nested',
    name: 'Nested',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'picker',
            name: 'Picker',
            fields: [
              {
                key: 'variations',
                type: 'table',
                rowLabel: 'section',
                tags: ['variation'],
                columns: [
                  { key: 'section', type: 'string' },
                  {
                    key: 'options',
                    type: 'table',
                    rowLabel: 'value',
                    tags: ['option'],
                    columns: [
                      { key: 'value', type: 'string', required: true },
                      { key: 'state', type: 'enum', options: ['available', 'selected'] },
                      {
                        key: 'extras',
                        type: 'table',
                        columns: [{ key: 'note', type: 'string', required: true }],
                      },
                    ],
                  },
                ],
              },
              {
                key: 'groups',
                type: 'table',
                required: true,
                columns: [
                  { key: 'name', type: 'string' },
                  {
                    key: 'items',
                    type: 'table',
                    required: true,
                    columns: [{ key: 'label', type: 'string' }],
                  },
                ],
              },
            ],
          },
          {
            id: 'chooser',
            name: 'Chooser',
            fields: [
              { key: 'pick', type: 'ref', accepts: { tags: ['option'] } },
              {
                key: 'picks',
                type: 'table',
                columns: [
                  { key: 'choice', type: 'ref', accepts: { tags: ['option'] } },
                  {
                    key: 'inner',
                    type: 'table',
                    columns: [
                      { key: 'target', type: 'ref', accepts: { tags: ['option'] } },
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
  edit(raw);
  const parsed = parseSpec(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

/**
 * Project with the specialization applied: `P` (picker) with the variations `V1` ("Color") and `V2` ("Size");
 * `V1` holds the options `O1` ("Black") and `O2` ("White"), `V2` the option `O3` ("M"); `O1` holds the extra `X1`.
 * `C` (chooser) has no value yet.
 */
export function nestedProject(edit: (raw: Raw) => void = () => undefined): Project {
  let p = emptyProject();
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 1000 });
  for (const id of ['M1', 'M2']) {
    p = createMarking(p, {
      id,
      containerId: 'I1',
      rect: { x: 10, y: 10, width: 100, height: 100 },
    });
  }
  p = applySpecialization(p, nestedSpec(edit), { newId: idGen('LS') });
  const layerId = p.layers.find((l) => l.spec?.layerId === 'ui')!.id;
  p = addTypedAnnotation(p, {
    id: 'P',
    markingId: 'M1',
    layerId,
    type: { specId: 'nested', typeId: 'picker' },
  });
  p = addTypedAnnotation(p, {
    id: 'C',
    markingId: 'M2',
    layerId,
    type: { specId: 'nested', typeId: 'chooser' },
  });
  p = addTableRow(p, 'P', 'variations', 'V1');
  p = setTableCell(p, 'P', 'variations', 'V1', 'section', 'Color');
  p = addTableRow(p, 'P', 'variations', 'V2');
  p = setTableCell(p, 'P', 'variations', 'V2', 'section', 'Size');
  return p;
}

/**
 * `nestedProject()` with the options and the extra: `V1` "Color" holds `O1` "Black" (with the extra `X1`, no label)
 * and `O2` "White"; `V2` "Size" holds `O3` (no label).
 */
export function nestedWorld(): Project {
  let p = nestedProject();
  p = addTableRow(p, 'P', 'variations', 'O1', { rowId: 'V1', column: 'options' });
  p = setTableCell(p, 'P', 'variations', 'O1', 'value', 'Black');
  p = addTableRow(p, 'P', 'variations', 'O2', { rowId: 'V1', column: 'options' });
  p = setTableCell(p, 'P', 'variations', 'O2', 'value', 'White');
  p = addTableRow(p, 'P', 'variations', 'O3', { rowId: 'V2', column: 'options' });
  p = addTableRow(p, 'P', 'variations', 'X1', { rowId: 'O1', column: 'extras' });
  return p;
}
