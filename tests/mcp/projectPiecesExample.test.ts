// The project's own pieces (stage #4002, F1, decision 37): the example library of the agent guide,
// extracted from its fenced block, validates with `validate_library` at level 3 and mixes, in one
// batch, with the components of another applied library. Its colors name tokens with
// `$tokenNamed` and a literal name, and draw the applied library's token in the dark mode.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { decodeImage } from '../../mcp/image/codecs';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { ok } from './proposalSupport';
import { connect, type Connection } from './workspace';

const MARKER =
  '**A worked example: a small library written when the person asks for a piece the libraries lack.**';
const LAYER = 'cccccccc-0000-4000-8000-000000000001';

/** The files of the example library: the first fenced `json` block after the guide's marker. */
function guideLibrary(): Record<string, unknown> {
  const guide = readFileSync('docs/AGENT-GUIDE.md', 'utf8');
  const at = guide.indexOf(MARKER);
  expect(at, 'the guide has the example under "Writing a library"').toBeGreaterThan(-1);
  const writing = guide.indexOf('### Writing a library');
  const next = guide.indexOf('\n### ', writing + 1);
  expect(at, 'the example sits inside "Writing a library"').toBeGreaterThan(writing);
  expect(at, 'the example sits inside "Writing a library"').toBeLessThan(next);
  expect(guide).not.toContain('### The project’s own pieces'.replace('’', "'"));
  const match = /```json\n([\s\S]*?)\n```/.exec(guide.slice(at));
  expect(match, 'the section has a fenced json block').not.toBeNull();
  return JSON.parse(match![1]!) as Record<string, unknown>;
}

function writeFiles(dir: string, files: Record<string, unknown>): void {
  for (const [path, doc] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), JSON.stringify(doc, null, 2));
  }
}

const PRIMARY = { light: '#1976D2', dark: '#90CAF9' };

/** A library of its own, with a light and a dark `primary` token and a panel that holds a slot. */
const UI_FILES = {
  'ui.spec.json': {
    format: 'mapping-spec',
    formatVersion: 15,
    id: 'ui',
    name: 'Ui',
    version: 1,
    tokens: {
      modes: ['light', 'dark'],
      values: {
        primary: PRIMARY,
        tertiary: { light: '#7B1FA2', dark: '#CE93D8' },
        'on-primary': { light: '#FFFFFF', dark: '#0D2A4A' },
        surface: { light: '#FFFFFF', dark: '#1C1B1F' },
      },
    },
    layers: [
      {
        id: 'ui',
        name: 'Ui',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'panel',
            name: 'Panel',
            component: 'components/panel.json',
            fields: [],
          },
        ],
      },
    ],
  },
  'components/panel.json': {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'panel',
    name: 'Panel',
    size: { width: 380, height: 400 },
    template: {
      type: 'frame',
      fill: { $token: 'surface' },
      layout: { type: 'column', gap: 12, padding: 10 },
      children: [{ type: 'slot' }],
    },
  },
};

let base: string;
let mcp: Connection;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-pieces-'));
  writeFiles(join(base, 'libraries', 'mine'), guideLibrary());
  const ui = join(base, 'telas', 'specs', 'ui');
  writeFiles(ui, UI_FILES);
  const parsed = parseSpecText(readFileSync(join(ui, 'ui.spec.json'), 'utf8'));
  if (!parsed.ok) throw new Error(`invalid spec: ${JSON.stringify(parsed)}`);
  let p = projectWithLayer({
    name: 'telas',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  p = applySpecialization(p, parsed.spec, { packageSpecName: 'ui.spec.json' });
  writeFileSync(join(base, 'telas', 'mapping.json'), serialize(p));
  mcp = await connect([base]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

interface Validated {
  valid: boolean;
  errors: unknown[];
  warnings: unknown[];
  summary: { level: number; components: number };
}

/** The batch of the guide's example: the library first, then a panel of the other library that holds both pieces. */
function batch(drawingMode?: string): Record<string, unknown>[] {
  return [
    { op: 'apply_specialization', file: 'libraries/mine' },
    {
      op: 'add_container',
      as: '$screen',
      name: 'Dashboard',
      width: 400,
      height: 420,
      background: { $token: 'surface' },
      ...(drawingMode ? { drawingMode } : {}),
    },
    {
      op: 'create_tree',
      container: '$screen',
      tree: {
        type: 'ui/panel',
        children: [
          {
            type: 'mine/hero',
            values: {
              title: 'Revenue',
              trend: [
                { day: 0, value: 3 },
                { day: 1, value: 6 },
                { day: 2, value: 4 },
                { day: 3, value: 8 },
              ],
            },
          },
          {
            type: 'mine/bars',
            values: {
              bars: [
                { label: 'Mon', value: 40 },
                { label: 'Tue', value: 90 },
              ],
            },
          },
        ],
      },
    },
  ];
}

async function pixels(mode?: string): Promise<Set<string>> {
  const result = await mcp.client.callTool({
    name: 'render_container',
    arguments: { project: 'telas', ref: '$screen', operations: batch(mode) },
  });
  const content = result.content as { type: string; data?: string }[];
  expect(result.isError, JSON.stringify(content)).not.toBe(true);
  const data = content.find((c) => c.type === 'image')!.data!;
  const { raster } = await decodeImage(Buffer.from(data, 'base64'));
  const seen = new Set<string>();
  for (let i = 0; i < raster.data.length; i += 4) {
    seen.add(
      [0, 1, 2]
        .map((k) => raster.data[i + k]!.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase(),
    );
  }
  return seen;
}

describe('the example library of the guide', () => {
  it('validates at level 3, with two components, no error and no warning', async () => {
    const result = ok(
      await mcp.call<Validated>('validate_library', { path: 'libraries/mine' }),
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.summary).toMatchObject({ level: 3, components: 2 });
  });

  it('names its colors with $tokenNamed and a literal name', () => {
    const text = JSON.stringify(guideLibrary());
    expect(text).toContain('"$tokenNamed":"primary"');
    expect(text).not.toContain('"$token":');
  });

  it('mixes with the components of another library in one create_tree batch', async () => {
    const result = await mcp.client.callTool({
      name: 'plan_changes',
      arguments: { project: 'telas', operations: batch() },
    });
    const text = (result.content as { text?: string }[])[0]!.text!;
    expect(result.isError, text).not.toBe(true);
    const plan = JSON.parse(text) as { errors?: unknown[] };
    expect(plan.errors ?? []).toEqual([]);
  });

  it('draws the applied library’s token in each mode, not its own default', async () => {
    const light = await pixels();
    const dark = await pixels('dark');
    expect(light.has(PRIMARY.light.slice(1))).toBe(true);
    expect(light.has(PRIMARY.dark.slice(1))).toBe(false);
    expect(dark.has(PRIMARY.dark.slice(1))).toBe(true);
    expect(dark.has(PRIMARY.light.slice(1))).toBe(false);
    // The literal `default` of the example is only for a library without the token.
    expect(light.has('1E88E5')).toBe(false);
    expect(dark.has('1E88E5')).toBe(false);
  });
});
