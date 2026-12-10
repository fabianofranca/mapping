import { createPerson, personFilePath, serializePerson } from '../../src/model';
import { mentionsFiles } from './mentionsFixture';

// The folder of the mention chip e2e (stage #4537, C3): the `people-mentions` project with its card drawing the
// summary through a `markdown` item (so each mention is a chip), a note that mentions both people, Ana with a
// photo (a PNG named `ana.webp`: the browser decodes by content) and Bruno without one.

const COMPONENT_FILE = 'specs/people-mentions/components/card.json';
const NOW = '2026-12-09T12:00:00.000Z';

// A 2×1 PNG (decodable by the browser).
const PNG_2X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGM4YWNjY3MCAAjHAoFghmlbAAAAAElFTkSuQmCC',
  'base64',
);

export const NOTE = 'See @[ana@example.com] and @[bruno@example.com] about it';

export interface FolderFile {
  readonly path: string;
  readonly data: number[];
}

export function chipFiles(): FolderFile[] {
  const files = mentionsFiles();
  const component = JSON.parse(files.get(COMPONENT_FILE)!) as {
    template: { children: Record<string, unknown>[] };
  };
  const first = component.template.children[0]!;
  delete first.text;
  first.runs = [{ markdown: { $field: 'summary' } }];
  first.width = 220;
  first.height = 'hug';
  files.set(COMPONENT_FILE, JSON.stringify(component, null, 2));
  const project = JSON.parse(files.get('mapping.json')!) as {
    annotations: { values?: Record<string, unknown> }[];
  };
  const annotation = project.annotations[0]!;
  annotation.values = { ...annotation.values, summary: NOTE };
  files.set('mapping.json', JSON.stringify(project, null, 2));
  const ana = createPerson({
    id: 'ana',
    name: 'Ana Souza',
    email: 'ana@example.com',
    role: null,
    photo: 'ana.webp',
    at: NOW,
  });
  files.set(personFilePath('ana'), serializePerson(ana));
  const out: FolderFile[] = [...files].map(([path, data]) => ({
    path,
    data: [...Buffer.from(data)],
  }));
  out.push({ path: 'people/ana.webp', data: [...PNG_2X1] });
  return out;
}
