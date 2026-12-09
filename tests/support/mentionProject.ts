// A project with one `card` annotation (owner: person, watchers: person[], note: mentions, body: plain string): the
// fixture of the mention inbox tests (stage #4149, MN6).
import {
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpec,
  type JsonValue,
  type Project,
  type ThreadAuthor,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';

export const ANA = 'ana@x.org';
export const BRUNO: ThreadAuthor = { kind: 'human', name: 'Bruno', email: 'bruno@x.org' };

function spec() {
  const result = parseSpec({
    format: 'mapping-spec',
    formatVersion: 39,
    id: 'people',
    name: 'People',
    version: 1,
    platforms: [{ id: 'web', name: 'Web', language: 'typescript' }],
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'card',
            name: 'Card',
            code: {
              web: {
                symbol: 'Card',
                path: 'src/Card.tsx',
                params: {
                  owner: 'owner',
                  watchers: 'watchers',
                  note: 'note',
                  body: 'body',
                },
              },
            },
            fields: [
              { key: 'owner', type: 'person' },
              { key: 'watchers', type: 'person', multiple: true },
              { key: 'note', type: 'string', mentions: true },
              { key: 'body', type: 'string' },
            ],
          },
        ],
      },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.spec;
}

export function project(values: Record<string, JsonValue>): Project {
  let p = applySpecialization(emptyProject(), spec(), { newId: () => 'LP' });
  p = createMarking(p, {
    id: 'M1',
    containerId: null,
    rect: { x: 0, y: 0, width: 100, height: 50 },
  });
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LP',
    type: { specId: 'people', typeId: 'card' },
  });
  return {
    ...p,
    annotations: p.annotations.map((a) =>
      a.id === 'A1' ? { ...a, values: { ...a.values, ...values } } : a,
    ),
  };
}
