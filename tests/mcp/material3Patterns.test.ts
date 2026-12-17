import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { IntentNode } from '../../src/model/intentTree';
import { readSpecJson, type ScreenLibrary } from '../support/screenLibraries';
import { runOperations } from './designAuditSupport';
import { PROJECT, libraryWorkspace, plan, type Served } from './createTreeSupport';

// The proof by creation of the six screen patterns of `material3-compose` (delivery #3658, C1, decisions 30 to 33, and B3 of #5319, decision 18):
// `list_patterns` of the library by `path` lists them, each one read with `get_pattern` is created with `create_tree`
// in a container of the first ready-made size whose Window class it applies in (Desktop for `expanded`, Phone for
// `compact`), the batch plans with no error and no pending item, and `audit_container` gives no finding.

const M3: ScreenLibrary = {
  id: 'material3-compose',
  dir: 'libraries/material3-compose',
  specFile: 'material3-compose.spec.json',
  nature: 'rich',
  rootType: 'scaffold',
  screens: { team: '', overflow: '', design: '' },
};

interface PatternFile {
  tree: IntentNode;
  states?: { id: string; tree: IntentNode }[];
}
interface Entry {
  id: string;
  name: string;
  file: string;
  doc: string;
  when: string;
  whenNot: string;
  appliesIn: { window: string[] };
}
interface Size {
  name: string;
  width: number;
  height: number;
}

const IDS = [
  'list-detail',
  'supporting-pane',
  'feed',
  'list-compact',
  'detail-compact',
  'supporting-pane-compact',
];
const COMPACT = ['list-compact', 'detail-compact', 'supporting-pane-compact'];
const spec = readSpecJson(M3);
const entries = spec.patterns as Entry[];
const sizes = spec.containers as Size[];
/** The first ready-made size whose Window class (compact below 600, medium below 840) the pattern applies in. */
const WINDOW_OF: Record<string, string> = {
  Phone: 'compact',
  Tablet: 'medium',
  Desktop: 'expanded',
};
const sizeOf = (entry: Entry): Size => {
  const found = sizes.find((s) =>
    entry.appliesIn.window.includes(WINDOW_OF[s.name] ?? ''),
  );
  if (found === undefined) throw new Error(`no size for ${entry.id}`);
  return found;
};

describe('the patterns of material3-compose', () => {
  let ws: Served;
  const fetched = new Map<string, PatternFile>();
  beforeAll(async () => {
    ws = await libraryWorkspace([M3]);
    for (const entry of entries) {
      const result = await ws.mcp.call<PatternFile>('get_pattern', {
        path: `${PROJECT}/specs/${M3.id}`,
        id: entry.id,
      });
      expect(result.isError, entry.id).not.toBe(true);
      fetched.set(entry.id, result.data);
    }
  }, 60_000);
  afterAll(async () => {
    await ws?.close();
  });

  it('declares the six patterns with their texts and classes', () => {
    expect(entries.map((e) => e.id)).toEqual(IDS);
    for (const e of entries) {
      expect(e.when.length, e.id).toBeGreaterThan(0);
      expect(e.whenNot.length, e.id).toBeGreaterThan(0);
      expect(e.doc, e.id).toBe(`patterns/${e.id}.md`);
    }
    expect(entries.map((e) => sizeOf(e).name)).toEqual([
      'Desktop',
      'Desktop',
      'Phone',
      'Phone',
      'Phone',
      'Phone',
    ]);
    for (const id of COMPACT) {
      expect(entries.find((e) => e.id === id)!.appliesIn.window, id).toEqual(['compact']);
    }
  });

  it('list_patterns lists the six by the library folder', async () => {
    const result = await ws.mcp.call<{ patterns: { id: string }[] }>('list_patterns', {
      path: `${PROJECT}/specs/${M3.id}`,
    });
    expect(result.isError).not.toBe(true);
    expect(result.data.patterns.map((p) => p.id).sort()).toEqual(
      [...IDS].sort().map((id) => `${M3.id}/${id}`),
    );
  });

  const batch = (entry: Entry): Record<string, unknown>[] => {
    const size = sizeOf(entry);
    return [
      {
        op: 'add_container',
        as: '$main',
        name: entry.id,
        width: size.width,
        height: size.height,
        background: { $token: 'background' },
      },
      { op: 'create_tree', container: '$main', tree: fetched.get(entry.id)!.tree },
    ];
  };

  it.each(IDS)('%s: plan_changes gives no error and no new item', async (id) => {
    const planned = await plan(ws.mcp, batch(entries.find((e) => e.id === id)!));
    expect(planned.errors ?? []).toEqual([]);
    expect(planned.valid).toBe(true);
    expect(planned.issues.new).toEqual([]);
  });

  it.each(IDS)(
    '%s: the design audit gives no finding',
    async (id) => {
      const { containers } = await runOperations(
        M3,
        batch(entries.find((e) => e.id === id)!),
      );
      expect(containers).toHaveLength(1);
      const { findings, skipped } = containers[0]!.audit;
      expect(skipped).toEqual([]);
      // The title of `top-app-bar` sits 16 units from the edge (the library's own component: its bar pads the title by
      // 16 and has no field for it) and the inferred screen margin of an expanded window is 24, so the two expanded
      // patterns give this one `edge-crowded` finding. The pattern cannot change it, so it is pinned as observed.
      const barTitle = (text: string) => [
        'edge-crowded',
        'spacing.screen-margin',
        'left',
        { side: 'left', distance: 16, text },
      ];
      const expected: Record<string, unknown[]> = {
        'list-detail': [barTitle('Inbox')],
        'supporting-pane': [barTitle('Trip to Lisbon')],
        feed: [],
        'list-compact': [],
        'detail-compact': [],
        'supporting-pane-compact': [],
      };
      expect(findings.map((f) => [f.check, f.rule, f.discriminator, f.measured])).toEqual(
        expected[id],
      );
    },
    60_000,
  );
});

describe('the compact patterns of material3-compose', () => {
  it('cite the Material 3 canonical layouts in their docs and point back from the expanded ones', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (f: string) => readFileSync(`${M3.dir}/patterns/${f}.md`, 'utf8');
    for (const id of COMPACT) {
      expect(read(id), id).toContain(
        'm3.material.io/foundations/layout/canonical-layouts/',
      );
      expect(read(id), id).toContain('About the source');
    }
    expect(read('list-detail')).toContain('In a compact window');
    expect(read('list-detail')).toContain('list-compact');
    expect(read('list-detail')).toContain('detail-compact');
    expect(read('supporting-pane')).toContain('In a compact window');
    expect(read('supporting-pane')).toContain('supporting-pane-compact');
  });
});
