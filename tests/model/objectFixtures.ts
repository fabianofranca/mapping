// Fixtures of object values (stage #4557, OB2): an `objects` specialization (`formatVersion` 35) with the `avatar` type
// (a polymorphic `variant` object, a `form` object whose `fieldName` is a `ref` target, a `filters` object that holds
// a table, a `meta` object with a nested object) and the `list` type (a table whose `price` column is an object that
// itself holds a table), and the project that applies it.
import {
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpec,
  type Project,
  type Spec,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { idGen } from './specFixtures';

export type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function objectSpec(edit: (raw: Raw) => void = () => undefined): Spec {
  const raw: Raw = {
    format: 'mapping-spec',
    formatVersion: 35,
    id: 'objects',
    name: 'Objects',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'avatar',
            name: 'Avatar',
            fields: [
              { key: 'title', type: 'string' },
              {
                key: 'variant',
                type: 'object',
                fields: [
                  {
                    key: 'kind',
                    type: 'enum',
                    options: ['initial', 'photo', 'icon'],
                    default: 'initial',
                  },
                  {
                    key: 'category',
                    type: 'enum',
                    options: ['a', 'b'],
                    visibleWhen: { kind: 'initial' },
                  },
                  {
                    key: 'label',
                    type: 'string',
                    required: true,
                    visibleWhen: { kind: 'initial' },
                  },
                  {
                    key: 'url',
                    type: 'string',
                    required: true,
                    visibleWhen: { kind: 'photo' },
                  },
                  { key: 'size', type: 'number', default: 12 },
                ],
              },
              {
                key: 'form',
                type: 'object',
                fields: [
                  { key: 'formId', type: 'string' },
                  { key: 'fieldName', type: 'string', tags: ['form-field'] },
                ],
              },
              {
                key: 'filters',
                type: 'object',
                fields: [
                  { key: 'mode', type: 'enum', options: ['all', 'some'], default: 'all' },
                  {
                    key: 'chips',
                    type: 'table',
                    rowLabel: 'label',
                    tags: ['chip'],
                    columns: [
                      { key: 'label', type: 'string', required: true },
                      { key: 'color', type: 'string' },
                    ],
                  },
                ],
              },
              {
                key: 'meta',
                type: 'object',
                fields: [
                  { key: 'owner', type: 'ref', accepts: { tags: ['form-field'] } },
                  {
                    key: 'deep',
                    type: 'object',
                    fields: [
                      { key: 'note', type: 'string', required: true },
                      { key: 'count', type: 'number' },
                    ],
                  },
                ],
              },
              { key: 'link', type: 'ref', accepts: { tags: ['form-field', 'chip'] } },
            ],
          },
          {
            id: 'list',
            name: 'List',
            fields: [
              {
                key: 'items',
                type: 'table',
                rowLabel: 'name',
                tags: ['item'],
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
                      { key: 'link', type: 'ref', accepts: { tags: ['form-field'] } },
                      {
                        key: 'tiers',
                        type: 'table',
                        rowLabel: 'name',
                        tags: ['tier'],
                        columns: [
                          { key: 'name', type: 'string' },
                          { key: 'from', type: 'number', required: true },
                        ],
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
  edit(raw);
  const parsed = parseSpec(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

/** `A` (avatar), `A2` (avatar) and `L` (list), all created with their defaults. */
export function objectProject(edit: (raw: Raw) => void = () => undefined): Project {
  let p = emptyProject();
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 1000 });
  for (const id of ['M1', 'M2', 'M3']) {
    p = createMarking(p, {
      id,
      containerId: 'I1',
      rect: { x: 10, y: 10, width: 100, height: 100 },
    });
  }
  p = applySpecialization(p, objectSpec(edit), { newId: idGen('LS') });
  const layerId = p.layers.find((l) => l.spec?.layerId === 'ui')!.id;
  const type = (typeId: string) => ({ specId: 'objects', typeId });
  p = addTypedAnnotation(p, { id: 'A', markingId: 'M1', layerId, type: type('avatar') });
  p = addTypedAnnotation(p, { id: 'A2', markingId: 'M2', layerId, type: type('avatar') });
  p = addTypedAnnotation(p, { id: 'L', markingId: 'M3', layerId, type: type('list') });
  return p;
}
