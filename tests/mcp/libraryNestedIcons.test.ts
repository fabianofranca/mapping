// E1 (#5138, decision 27 of #5128): `validate_library` level 3 and `plan_library_update` draw the inner
// components of `component` nodes with the library's icons: no false `unknown icon`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { wrapperPackage } from '../support/nestedIconsPackage';
import { ok } from './proposalSupport';
import { createRoleWorkspace, type RoleWorkspace } from './roleWorkspace';
import { connect, type Connection } from './workspace';

interface Report {
  valid: boolean;
  warnings: { message: string }[];
}

let ws: RoleWorkspace;
let mcp: Connection;

function writeLibrary(name: string, icon: string): void {
  for (const file of wrapperPackage(icon)) {
    const path = join(ws.root, name, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.text ?? '');
  }
}

beforeAll(async () => {
  ws = createRoleWorkspace();
  writeLibrary('lib-icons', 'close');
  writeLibrary('lib-icons-bad', 'cloud');
  mcp = await connect([ws.root], { cwd: ws.root });
});

afterAll(async () => {
  await mcp?.close();
});

const unknown = (report: Report): string[] =>
  report.warnings.map((w) => w.message).filter((m) => m.includes('unknown icon'));

describe('nested icons over stdio', () => {
  it('validate_library level 3: no false "unknown icon"', async () => {
    const report = ok(
      await mcp.call<Report>('validate_library', { path: 'lib-icons', level: 3 }),
    );
    expect(unknown(report)).toEqual([]);
  });

  it('plan_library_update: no false "unknown icon"', async () => {
    const result = ok(
      await mcp.call<{ validation: Report }>('plan_library_update', {
        project: ws.project,
        path: 'lib-icons',
      }),
    );
    expect(unknown(result.validation)).toEqual([]);
  });

  it('a real unknown icon still warns once', async () => {
    const report = ok(
      await mcp.call<Report>('validate_library', { path: 'lib-icons-bad', level: 3 }),
    );
    expect(unknown(report)).toHaveLength(1);
  });
});
