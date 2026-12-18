// Stage #5127, LM1 (decision 18): the layer `icon` in a proposal (`PROPOSAL_LAYER_ICONS_FORMAT_VERSION`).
import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_FORMAT_VERSIONS,
  PROPOSAL_LAYER_ICONS_FORMAT_VERSION,
  addLayer,
  applyAccepted,
  parseProposal,
  proposalFormatVersionFor,
  serializeProposal,
  setLayerIcon,
  type Project,
  type Proposal,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { AT, changeOf, decided, propose } from './proposalFixtures';

const V = PROPOSAL_LAYER_ICONS_FORMAT_VERSION;

function base(): Project {
  return addLayer(emptyProject(), { id: 'F1', name: 'Free', color: '#1E88E5' });
}

describe('proposal formatVersion with a layer icon', () => {
  it('the version is listed and above the merge edit', () => {
    expect(V).toBeGreaterThan(21);
    expect(PROPOSAL_FORMAT_VERSIONS).toContain(V);
  });

  it('the diff of a free layer icon is a layer change with field icon', () => {
    const after = setLayerIcon(base(), 'F1', { pack: 'brand', name: 'star' });
    const p = propose(base(), after);
    const change = changeOf(p, 'layer', 'F1', 'icon');
    expect(change.kind).toBe('update');
    expect(change.from).toBeNull();
    expect(change.to).toEqual({ pack: 'brand', name: 'star' });
  });

  it('removing the icon is a change to null', () => {
    const withIcon = setLayerIcon(base(), 'F1', { spec: 'marks', name: 'bolt' });
    const p = propose(withIcon, base());
    const change = changeOf(p, 'layer', 'F1', 'icon');
    expect(change.from).toEqual({ spec: 'marks', name: 'bolt' });
    expect(change.to).toBeNull();
  });

  it('a created layer value carries the icon', () => {
    const after = addLayer(base(), {
      id: 'F2',
      name: 'New',
      color: '#FB8C00',
      icon: { spec: 'marks', name: 'bolt' },
    });
    const created = changeOf(propose(base(), after), 'layer', 'F2');
    expect(created.to).toMatchObject({ id: 'F2', icon: { spec: 'marks', name: 'bolt' } });
  });

  it('such a proposal is written at the new version, and only then', () => {
    const plain = propose(
      base(),
      addLayer(base(), { id: 'F2', name: 'x', color: '#000000' }),
    );
    expect(plain.formatVersion).toBeLessThan(V);
    const after = setLayerIcon(base(), 'F1', { pack: 'brand', name: 'star' });
    expect(propose(base(), after).formatVersion).toBe(V);
    expect(proposalFormatVersionFor(propose(base(), after).changes, 4)).toBe(V);
  });

  it('a file below the version with the icon is refused; at the version it parses', () => {
    const after = setLayerIcon(base(), 'F1', { pack: 'brand', name: 'star' });
    const p = propose(base(), after);
    expect(parseProposal(JSON.parse(serializeProposal(p))).ok).toBe(true);
    const old = serializeProposal({ ...p, formatVersion: V - 1 } as never);
    const result = parseProposal(JSON.parse(old));
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).toContain(
      `layer icons only exist in formatVersion ${V} or later`,
    );
  });

  it('applying sets the key, and null removes it', () => {
    const after = setLayerIcon(base(), 'F1', { pack: 'brand', name: 'star' });
    const accept = (project: Project, p: Proposal): Project => {
      const open = decided(p, project, { level: 'proposal', id: null }, 'accepted');
      const result = applyAccepted(project, open, AT);
      if (!result.ok) throw new Error(JSON.stringify(result.issues));
      return result.project;
    };
    const applied = accept(base(), propose(base(), after));
    expect(applied.layers[1]?.icon).toEqual({ pack: 'brand', name: 'star' });
    const undone = accept(applied, propose(applied, base()));
    expect(Object.hasOwn(undone.layers[1] ?? {}, 'icon')).toBe(false);
  });
});
