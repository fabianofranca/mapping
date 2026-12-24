import JSZip from 'jszip';
import {
  addBackgroundContainer,
  addTypedAnnotation,
  applySpecialization,
  buildProposal,
  proposalFilePath,
  serializeProposal,
  setFieldValue,
  type Project,
  type Proposal,
  createMarking,
  createPage,
  parseSpec,
  serialize,
  specFiles,
} from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';

// "Objects" project of OB6 (#4580 of #4557): an avatar type whose `variant` object is polymorphic (`kind` decides which
// inner fields show: `label` for `initial`, a required `url` for `photo`), with a nested `meta` object, on one marking.

const NOW = '2026-12-09T12:00:00.000Z';
const SPEC_ID = 'objects';

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 35,
  id: SPEC_ID,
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
                {
                  key: 'meta',
                  type: 'object',
                  fields: [{ key: 'note', type: 'string' }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

function objectsProject(): Project {
  const parsed = parseSpec(SPEC);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = projectWithLayer({
    id: '00000000-0000-4000-8000-0000000007e3',
    name: 'Objects',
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
    name: 'Avatar',
  });
  const layerId = p.layers.find((l) => l.spec?.layerId === 'ui')!.id;
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId,
    type: { specId: SPEC_ID, typeId: 'avatar' },
  });
  return p;
}

async function objectsFiles(p: Project, proposal?: Proposal): Promise<Buffer> {
  const zip = new JSZip();
  const opts = { date: new Date(NOW), compression: 'DEFLATE' as const };
  zip.file('mapping.json', serialize(p), opts);
  for (const [path, body] of specFiles(p)) zip.file(path, body, opts);
  if (proposal) {
    zip.file(proposalFilePath(proposal.id), serializeProposal(proposal), opts);
  }
  return zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}

/** Project zip: a screen with one avatar annotation. */
export async function objectsZip(): Promise<Buffer> {
  return objectsFiles(objectsProject());
}

/** The avatar as a photo, with a proposal that changes only `variant.url`. */
export async function objectsReviewZip({ conflict = false } = {}): Promise<Buffer> {
  const variant = { kind: 'photo', url: 'images/avatar.png' };
  // A second page, so each review row also names its page (the long rows of a conflict).
  const start = conflict
    ? createPage(objectsProject(), { id: 'PG2', name: 'Another page' })
    : objectsProject();
  const base = setFieldValue(start, 'A1', 'variant', variant);
  const after = setFieldValue(base, 'A1', 'variant', {
    ...variant,
    url: 'images/other.png',
  });
  const proposal = buildProposal(base, after, {
    id: 'other-image',
    title: 'Other image',
    createdAt: NOW,
  });
  // With a conflict, the project's `url` moved on after the proposal was made.
  const current = conflict
    ? setFieldValue(base, 'A1', 'variant', { ...variant, url: 'images/third.png' })
    : base;
  return objectsFiles(current, proposal);
}
