// Findings of the tester of TB2 (#4121): the R0.2 and R2.4 steps of docs/TESTING.md and the "Never"
// list of docs/TESTING-NUVEM.md say what the app really does.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO = join(__dirname, '../..');
const guide = readFileSync(join(REPO, 'docs/TESTING.md'), 'utf8');
const cloud = readFileSync(join(REPO, 'docs/TESTING-NUVEM.md'), 'utf8');

function row(id: string): string {
  const line = guide.split('\n').find((l) => l.startsWith(`| ${id} |`));
  if (!line) throw new Error(`step ${id} not found`);
  return line;
}

describe('tester findings of TB2', () => {
  it('R0.2 waits for the empty-canvas message after Create', () => {
    expect(row('R0.2')).toMatch(/wait (up to \d+ s )?for "No images yet\./);
  });

  it('R2.4 selects Form before reading the annotation', () => {
    const r24 = row('R2.4');
    expect(r24).toContain('select **Form** in the **Tree**');
    expect(r24).toContain('`Model`, `User`, `name` = `string`');
  });

  it('the cloud "Never" list covers a copy the round created', () => {
    const bullet = cloud
      .split('\n')
      .find((l) => l.startsWith('- Delete projects or site data'));
    expect(bullet).toContain('a copy the round created');
    expect(bullet).toContain('**Remove from list**');
  });
});
