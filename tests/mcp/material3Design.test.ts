import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ScreenLibrary } from '../support/screenLibraries';
import { runOperations } from './designAuditSupport';
import { ok } from './proposalSupport';
import { connect, type Connection } from './workspace';

// The `design` section and the `topics` of `material3-compose` (delivery #5319, phase D1, decision 22): what
// `get_design_guidance` answers for the shipped library, and that `audit_container` reads the declared values.

type Json = Record<string, unknown>;

interface Guidance {
  libraries: {
    spec: string;
    declared: boolean;
    spacing?: { scale?: Json; screenMargin: Json & { source: string } };
    typography?: { roles: { name: string }[]; source: string };
    actions?: { primary: Json[]; source: string };
    documents: { id: string; topics: string[] }[];
    missing?: string[];
  }[];
}

const DIR = 'libraries/material3-compose';
const LIB: ScreenLibrary = {
  id: 'material3-compose',
  dir: DIR,
  specFile: 'material3-compose.spec.json',
  nature: 'rich',
  rootType: 'scaffold',
  screens: { team: '', overflow: '', design: '' },
};

let root: string;
let mcp: Connection;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-material3-design-'));
  mkdirSync(join(root, 'specializations'));
  cpSync(resolve(DIR), join(root, 'specializations', LIB.id), { recursive: true });
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

describe('material3-compose design guidance', () => {
  it('declares the 15 roles, the margin per window and the primary actions', async () => {
    const answer = ok(
      await mcp.call<Guidance>('get_design_guidance', {
        path: 'specializations/material3-compose',
      }),
    );
    const lib = answer.libraries[0]!;
    expect(lib.declared).toBe(true);
    expect(lib.typography?.roles).toHaveLength(15);
    expect(lib.typography?.source).toBe('declared');
    expect(lib.spacing?.screenMargin.source).toBe('declared');
    expect(lib.spacing?.screenMargin).toMatchObject({
      by: 'window',
      values: {
        compact: { value: 16 },
        medium: { value: 24 },
        expanded: { value: 24 },
      },
    });
    // Material 3 states no spacing scale: the library declares none, so the server's is inferred.
    expect(lib.spacing?.scale).toMatchObject({
      source: expect.not.stringMatching(/^declared$/),
    });
    expect(lib.actions?.source).toBe('declared');
    expect(lib.actions?.primary).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'fab' }),
        expect.objectContaining({ type: 'extended-fab' }),
        expect.objectContaining({ type: 'button', where: { composable: ['Button'] } }),
      ]),
    );
  });

  it('carries topics on the two documents', async () => {
    const answer = ok(
      await mcp.call<Guidance>('get_design_guidance', {
        path: 'specializations/material3-compose',
      }),
    );
    const docs = Object.fromEntries(
      answer.libraries[0]!.documents.map((d) => [d.id, d.topics]),
    );
    expect(docs).toEqual({
      foundations: ['color', 'typography', 'states'],
      conventions: ['layout', 'components', 'alignment'],
    });
  });

  it('audit_container reads the declared roles on a compact screen', async () => {
    const operations = [
      {
        op: 'add_container',
        as: '$s',
        name: 'Compact',
        width: 360,
        height: 640,
        background: '#FFFFFF',
      },
      {
        op: 'create_marking',
        annotation: {
          type: 'material3-compose/button',
          values: { contentText: 'Save', composable: 'Button' },
        },
        container: '$s',
        rect: { x: 8, y: 100, width: 120, height: 40 },
      },
      {
        op: 'create_marking',
        annotation: { type: 'material3-compose/fab', values: { content: 'add' } },
        container: '$s',
        rect: { x: 280, y: 560, width: 56, height: 56 },
      },
    ];
    const { containers } = await runOperations(LIB, operations, [
      'primary-action-count',
      'edge-crowded',
    ]);
    const findings = containers[0]!.audit.findings;
    const count = findings.find((f) => f.check === 'primary-action-count')!;
    expect(count.basis).toBe('declared');
    expect(count.measured).toEqual({ count: 2 });
    const edge = findings.find((f) => f.check === 'edge-crowded')!;
    expect(edge.expected).toEqual({ margin: 16 });
  });
});
