// The MCP readers read the RESOLVED values (stage #4147, CL1, TS4): a linked field stored empty follows its type
// style, so the code of a `variants` case, the value of a field part, the value of an anchored field and the text
// filter of `list_markings` see what the style gives.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addBackgroundContainer,
  applySpecialization,
  applyStyle,
  createMarking,
  createStyle,
  parseSpecText,
  serialize,
  type Project,
} from '../../src/model';
import { annotationCode } from '../../mcp/codeViews';
import { LocalFileChecker } from '../../mcp/codeFiles';
import { Refs, type ResolvedItem } from '../../mcp/items';
import { listMarkings } from '../../mcp/markingList';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { Threads, resolveSubView } from '../../mcp/threads';
import { addChip, LAYER, specText } from '../model/styleFixtures';
import { emptyProject } from '../model/fixtures';
import { variantsProject, variantsSpec } from '../model/variantsFixtures';
import { seedThread } from './threadSupport';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let base: string;
let roots: Roots;
let loaded: LoadedProject;

/** I1 with M1 and the chip A1, which uses the style S1 and stores nothing for the linked `weight` and `size`. */
function sample(): Project {
  const parsed = parseSpecText(specText());
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => LAYER,
    packageSpecName: 'styles.spec.json',
  });
  p = addBackgroundContainer(p, {
    id: 'I1',
    width: 400,
    height: 300,
    background: '#FFFFFF',
  });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 10, y: 10, width: 100, height: 50 },
  });
  p = createStyle(
    p,
    {
      id: 'S1',
      type: { specId: 'styles', typeId: 'chip' },
      name: 'Warm',
      values: { weight: 4, size: 'l', caption: 'Sunrise banner' },
    },
    { newId: () => 'ROW1' },
  );
  p = addChip(p, 'A1');
  return applyStyle(p, 'A1', 'S1');
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-resolved-readers-'));
  const dir = join(base, 'styled');
  mkdirSync(join(dir, 'specs', 'styles'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'styles', 'styles.spec.json'), specText());
  writeFileSync(join(dir, 'mapping.json'), serialize(sample()));
  roots = new Roots([dir]);
  loaded = await loadProject(roots, await findProject(roots, 'styled'));
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('codeViews.ts', () => {
  it('annotationCode picks the variants case the style gives to the enum field', async () => {
    // The `style` enum of the button is the variants field; the type style S sets it, the annotation stores nothing.
    const spec = JSON.parse(JSON.stringify(variantsSpec())) as ReturnType<
      typeof variantsSpec
    >;
    const type = spec.layers[0]!.annotationTypes.find((t) => t.id === 'button')!;
    const styleField = type.fields.find((f) => f.key === 'style') as { default?: string };
    delete styleField.default;
    let p = variantsProject(spec);
    p = createStyle(
      p,
      {
        id: 'S',
        type: { specId: 'm3', typeId: 'button' },
        name: 'Out',
        values: { style: 'outlined' },
      },
      { newId: () => 'ROW1' },
    );
    p = applyStyle(p, 'BF', 'S');
    const a = p.annotations.find((x) => x.id === 'BF')!;
    expect(a.values?.style).toBeNull();
    const refs = new Refs({
      location: { name: 't', path: '/t' },
      project: p,
    } as unknown as LoadedProject);
    const code = (await annotationCode(
      { refs, files: new LocalFileChecker('/') },
      a,
    )) as Json;
    expect(code.compose.symbol).toBe('androidx.compose.material3.OutlinedButton');
  });
});

describe('threads.ts', () => {
  it('resolve of a field gives the value the style gives', () => {
    const item = {
      loaded,
      refs: new Refs(loaded),
      kind: 'a',
      id: 'A1',
      sub: { type: 'field', key: 'weight' },
    } as unknown as ResolvedItem;
    expect(resolveSubView(item).value).toBe(4);
  });

  it('get_thread on a field anchor gives the value the style gives', async () => {
    const dir = join(base, 'styled');
    const thread = seedThread(dir, {
      anchor: { kind: 'field', annotationId: 'A1', key: 'weight' },
      messages: [{ by: 'human', text: 'Why 4?' }],
    });
    const view = (await new Threads(roots).get(thread.id, 'styled')) as Json;
    expect(view.anchor.value).toBe(4);
  });
});

describe('markingList.ts', () => {
  it('the text filter finds a marking by a value its annotation gets from a style', () => {
    const found = listMarkings(new Refs(loaded), { text: 'sunrise' }) as Json;
    expect(found.total).toBe(1);
    expect(listMarkings(new Refs(loaded), { text: 'zzz' }).total).toBe(0);
  });
});
