import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildMergeProposal,
  mergeProjects,
  proposalDir,
  proposalFilePath,
  renameMarking,
  PROPOSAL_MERGE_EDIT_FORMAT_VERSION,
  parseProposal,
  serialize,
  serializeProposal,
  type Project,
} from '../../src/model';
import { mergeAddText } from '../../mcp/proposalViews';
import { encodePng, quadrants } from './images';
import {
  acceptAllAndApply,
  errorOf,
  hashOf,
  ok,
  propose,
  readProject,
  readProposal,
} from './proposalSupport';
import { connect, type Connection } from './workspace';

// A merge proposal over stdio in the real bundle (stage #3220, MG2): `get_proposal` and
// `list_proposals` show `merge`, `revise_proposal` answers `merge-proposal` and leaves the file
// alone, and `withdraw_proposal` works as usual (decision 16).

let base: string;
let root: string;
let mcp: Connection;
const dir = () => join(root, 'loja');
const proposalPath = (id: string) => join(dir(), proposalFilePath(id));
const AT = '2026-11-29T12:00:00.000Z';

/** Writes what the merge driver writes: the merged `mapping.json` and the merge proposal `id`. */
function writeMerge(id: string, status: 'open' | 'rejected' | 'applied' = 'open'): void {
  const before: Project = readProject(dir());
  const marking = before.markings[0]!;
  const result = mergeProjects(
    before,
    renameMarking(before, marking.id, `Ours ${id}`),
    renameMarking(before, marking.id, `Theirs ${id}`),
  );
  if ('refused' in result) throw new Error('merge refused');
  writeFileSync(join(dir(), 'mapping.json'), serialize(result.project));
  const proposal = buildMergeProposal(
    { ...result, kept: [{ entity: 'perspective', id: 'P1', field: null }] },
    { id, createdAt: AT },
  );
  mkdirSync(join(dir(), proposalDir(id)), { recursive: true });
  writeFileSync(proposalPath(id), serializeProposal({ ...proposal, status }));
}

const refOf = (id: string) => `p/${id}`;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-mergeprop-'));
  root = join(base, 'raiz');
  mkdirSync(join(root, 'fontes'), { recursive: true });
  writeFileSync(join(root, 'fontes', 'tela.png'), await encodePng(quadrants(600, 800)));
  mcp = await connect([root]);
  ok(await mcp.call('create_project', { path: 'loja', name: 'Shop' }));
  const seed = await propose(mcp, 'loja', [
    { op: 'add_container', as: '$t', file: 'fontes/tela.png', name: 'Screen' },
    {
      op: 'create_marking',
      container: '$t',
      name: 'Title',
      rect: { x: 10, y: 10, width: 80, height: 40 },
    },
  ]);
  acceptAllAndApply(dir(), seed.proposal.id);
});

afterAll(async () => {
  await mcp?.close();
});

interface Listed {
  proposals: { id: string; merge?: { kept: unknown[] } }[];
}
interface Got {
  proposal: { id: string; merge?: { kept: unknown[] }; origin: string };
  conflicts: number;
}

describe('a merge proposal over the MCP', () => {
  it('get_proposal and list_proposals show `merge`; an ordinary proposal has none', async () => {
    writeMerge('MERGE1');
    const got = ok(
      await mcp.call<Got>('get_proposal', { project: 'loja', ref: refOf('MERGE1') }),
    );
    expect(got.proposal.origin).toBe('git merge');
    expect(got.proposal.merge).toEqual({
      kept: [{ entity: 'perspective', id: 'P1', field: null }],
    });
    expect(got.conflicts).toBe(1);
    const list = ok(await mcp.call<Listed>('list_proposals', { project: 'loja' }));
    const row = list.proposals.find((r) => r.id === 'MERGE1');
    expect(row?.merge).toEqual({
      kept: [{ entity: 'perspective', id: 'P1', field: null }],
    });
    expect(list.proposals.filter((r) => r.merge !== undefined)).toHaveLength(1);
  });

  it('get_proposal shows an edited decision as `edited` with its value (formatVersion 21)', async () => {
    writeMerge('MERGEE1');
    const parsed = parseProposal(
      JSON.parse(readFileSync(proposalPath('MERGEE1'), 'utf8')),
    );
    if (!parsed.ok) throw new Error('unreadable');
    const change = parsed.proposal.changes.find((c) => c.kind === 'update');
    if (change === undefined) throw new Error('no update change');
    writeFileSync(
      proposalPath('MERGEE1'),
      serializeProposal({
        ...parsed.proposal,
        formatVersion: PROPOSAL_MERGE_EDIT_FORMAT_VERSION,
        decisions: {
          [change.id]: { state: 'accepted', at: AT, value: 'Both names' },
        },
      }),
    );
    const got = ok(
      await mcp.call<{
        changes: { id: string; state: string; edited?: boolean; editedValue?: unknown }[];
      }>('get_proposal', { project: 'loja', ref: refOf('MERGEE1') }),
    );
    const row = got.changes.find((c) => c.id === change.id);
    expect(row).toMatchObject({
      state: 'accepted',
      edited: true,
      editedValue: 'Both names',
    });
  });

  it('revise_proposal answers merge-proposal and the file is unchanged', async () => {
    writeMerge('MERGE2');
    const before = hashOf(proposalPath('MERGE2'));
    const mapping = hashOf(join(dir(), 'mapping.json'));
    const error = errorOf(
      await mcp.call('revise_proposal', {
        project: 'loja',
        ref: refOf('MERGE2'),
        operations: [{ op: 'update_marking', marking: 'm/x', name: 'Whatever' }],
      }),
    );
    expect(error.code).toBe('merge-proposal');
    expect(error.message).toBe(
      'a merge proposal is reviewed by the person; it is not revised',
    );
    // Also with `drop` only, and as a dry run.
    for (const args of [{ drop: ['c1'] }, { drop: ['c1'], dryRun: true }]) {
      const again = errorOf(
        await mcp.call('revise_proposal', {
          project: 'loja',
          ref: refOf('MERGE2'),
          ...args,
        }),
      );
      expect(again.code).toBe('merge-proposal');
    }
    expect(hashOf(proposalPath('MERGE2'))).toBe(before);
    expect(hashOf(join(dir(), 'mapping.json'))).toBe(mapping);
    expect(readProposal(dir(), 'MERGE2').merge).toBeDefined();
  });

  it('get_proposal_review never tells the agent to supersede or revise a merge proposal', async () => {
    writeMerge('MERGE4', 'rejected');
    const rejected = ok(
      await mcp.call<{ hint: string; revisable: boolean }>('get_proposal_review', {
        project: 'loja',
        ref: refOf('MERGE4'),
      }),
    );
    expect(rejected.revisable).toBe(false);
    expect(rejected.hint).not.toContain('supersedes');
    expect(rejected.hint).toContain('git add');
    writeMerge('MERGE5');
    ok(await mcp.call('withdraw_proposal', { project: 'loja', ref: refOf('MERGE5') }));
    const withdrawn = ok(
      await mcp.call<{ hint: string }>('get_proposal_review', {
        project: 'loja',
        ref: refOf('MERGE5'),
      }),
    );
    expect(withdrawn.hint).not.toContain('supersedes');
    expect(withdrawn.hint).not.toContain('wait for the review to finish');
    writeMerge('MERGE6');
    const open = ok(
      await mcp.call<{ hint: string }>('get_proposal_review', {
        project: 'loja',
        ref: refOf('MERGE6'),
      }),
    );
    expect(open.hint).toContain('wait for the review to finish');
  });

  it('the hints name the project folder: git add <absolute real path>, never git add mapping.json', async () => {
    const folder = realpathSync(dir());
    const hintOf = async (id: string) =>
      ok(
        await mcp.call<{ hint: string }>('get_proposal_review', {
          project: 'loja',
          ref: refOf(id),
        }),
      ).hint;
    writeMerge('MERGEH1');
    writeMerge('MERGEH2', 'applied');
    writeMerge('MERGEH3');
    ok(await mcp.call('withdraw_proposal', { project: 'loja', ref: refOf('MERGEH3') }));
    for (const id of ['MERGEH1', 'MERGEH2', 'MERGEH3']) {
      const hint = await hintOf(id);
      expect(hint).toContain(`git add ${folder}`);
      expect(hint).not.toContain('git add mapping.json');
    }
    const refused = errorOf(
      await mcp.call('revise_proposal', {
        project: 'loja',
        ref: refOf('MERGEH1'),
        drop: ['c1'],
      }),
    );
    expect(refused.code).toBe('merge-proposal');
    expect(refused.hint).toContain(`git add ${folder}`);
    expect(refused.hint).not.toContain('git add mapping.json');
    // The app removes the proposal folder: the hint never counts it among what `git add` takes (RV9, D33).
    expect(refused.hint).not.toContain('the proposal folder and the files');
    expect(refused.hint).toContain('the app removes the proposal folder');
  });

  it('propose_changes with supersedes of a merge proposal answers merge-proposal and writes nothing', async () => {
    const folder = realpathSync(dir());
    const marking = readProject(dir()).markings[0]!;
    const operations = [
      {
        op: 'update_marking',
        marking: `m/${marking.id.replaceAll('-', '').slice(0, 8)}`,
        name: 'Whatever',
      },
    ];
    const proposalsDir = join(dir(), 'proposals');
    const names = () => readdirSync(proposalsDir).sort();
    writeMerge('MERGES1');
    for (const withdraw of [false, true]) {
      if (withdraw) {
        ok(
          await mcp.call('withdraw_proposal', { project: 'loja', ref: refOf('MERGES1') }),
        );
      }
      const mapping = hashOf(join(dir(), 'mapping.json'));
      const merge = hashOf(proposalPath('MERGES1'));
      const folders = names();
      const error = errorOf(
        await mcp.call('propose_changes', {
          project: 'loja',
          title: 'Replace the merge',
          supersedes: refOf('MERGES1'),
          operations,
        }),
      );
      expect(error.code).toBe('merge-proposal');
      expect(error.message).toBe(
        'a merge proposal is reviewed by the person; it is not superseded',
      );
      expect(error.hint).toContain(`git add ${folder}`);
      expect(error.hint).toContain('without `supersedes`');
      expect(hashOf(join(dir(), 'mapping.json'))).toBe(mapping);
      expect(hashOf(proposalPath('MERGES1'))).toBe(merge);
      expect(names()).toEqual(folders);
      expect(readProposal(dir(), 'MERGES1').status).toBe(withdraw ? 'withdrawn' : 'open');
    }
  });

  it('a folder path with spaces or quotes is quoted so the git add can be pasted', () => {
    expect(mergeAddText('/work/loja')).toMatch(/^git add \/work\/loja \(/);
    expect(mergeAddText('/Users/Ana Silva/loja')).toMatch(
      /^git add '\/Users\/Ana Silva\/loja' \(/,
    );
    expect(mergeAddText("/a/it's")).toMatch(/^git add '\/a\/it'\\''s' \(/);
  });

  it('withdraw_proposal works as usual', async () => {
    writeMerge('MERGE3');
    ok(await mcp.call('withdraw_proposal', { project: 'loja', ref: refOf('MERGE3') }));
    const after = readProposal(dir(), 'MERGE3');
    expect(after.status).toBe('withdrawn');
    expect(JSON.parse(readFileSync(proposalPath('MERGE3'), 'utf8')).merge).toBeDefined();
  });
});
