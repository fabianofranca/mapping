import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ok } from './proposalSupport';
import { connect, type Connection } from './workspace';

// Stage #5441, phase C2 (decision 28): `validate_library` carries the library's design audit at level 3, as a `design`
// key (`{ types, findings }`) apart from `errors` and `warnings`. It never changes `valid`; below level 3 it is absent.

const UI = 'tests/fixtures/screen-libraries/ui';

interface Validated {
  valid: boolean;
  errors: unknown[];
  warnings: unknown[];
  design?: {
    types: number;
    findings: {
      type: string;
      cases: string[];
      modes: string[];
      check: string;
      rule: string;
      severity: string;
      measured: Record<string, unknown>;
      expected: Record<string, unknown>;
      hint: string;
    }[];
  };
}

let base: string;
let mcp: Connection;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-libdesign-'));
  cpSync(UI, join(base, 'clean'), { recursive: true });
  cpSync(UI, join(base, 'pale'), { recursive: true });
  const specPath = join(base, 'pale', 'ui.spec.json');
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  spec.tokens.values.outline.$value = {
    $axis: 'theme',
    light: '#EDEDED',
    dark: '#EDEDED',
  };
  writeFileSync(specPath, JSON.stringify(spec));
  mcp = await connect([base]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

const validate = async (path: string, level?: 1 | 2 | 3) =>
  ok(
    await mcp.call<Validated>('validate_library', { path, ...(level ? { level } : {}) }),
  );

describe('validate_library: design (decision 28)', () => {
  it('carries the design findings at level 3, with the cases and modes of each', async () => {
    const result = await validate('pale');
    expect(result.design?.types).toBeGreaterThan(5);
    const found = result.design!.findings.find(
      (f) => f.type === 'text-field' && f.check === 'contrast-parts-low',
    );
    expect(found).toMatchObject({
      rule: 'color.non-text-contrast',
      severity: 'must',
      cases: expect.arrayContaining(['preview']),
      modes: ['theme=light'],
    });
    expect(found!.hint).not.toBe('');
  });

  it('never changes valid, errors or warnings', async () => {
    const pale = await validate('pale');
    const clean = await validate('clean');
    expect(pale.design!.findings.length).toBeGreaterThan(clean.design!.findings.length);
    expect(pale.valid).toBe(clean.valid);
    expect(pale.errors).toEqual(clean.errors);
    expect(pale.warnings).toEqual(clean.warnings);
  });

  it('is absent below level 3', async () => {
    expect((await validate('pale', 2)).design).toBeUndefined();
    expect((await validate('pale', 1)).design).toBeUndefined();
  });

  it('is absent while the library has errors', async () => {
    const broken = join(base, 'broken');
    cpSync(join(base, 'pale'), broken, { recursive: true });
    const specPath = join(broken, 'ui.spec.json');
    const spec = JSON.parse(readFileSync(specPath, 'utf8'));
    spec.layers[0].annotationTypes[0].component = 'components/missing.json';
    writeFileSync(specPath, JSON.stringify(spec));
    const result = await validate('broken');
    expect(result.valid).toBe(false);
    expect(result.design).toBeUndefined();
  });

  it('is present at an explicit level 3', async () => {
    expect((await validate('pale', 3)).design).toBeDefined();
  });
});
