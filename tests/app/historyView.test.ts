import { describe, expect, it } from 'vitest';
import { workingFilesOf } from '../../src/app/historyView';
import type { Project } from '../../src/model';
import { createFolderStorage } from '../../src/storage/folder';
import { MemoryDirectory } from '../storage/memoryFs';

// The open project's files as a History snapshot reads them (Uncommitted changes, stage #3219).

function folder() {
  const root = new MemoryDirectory('projeto');
  root.put('images/b.png', 'b');
  root.put('images/a.png', 'a');
  root.put('specs/pkg/pkg.spec.json', '{}');
  root.put('specs/pkg/docs/readme.md', '# r');
  root.put('specs/other/other.spec.json', '{}');
  return createFolderStorage(root);
}

const project = {
  specializations: [
    { file: 'specs/pkg/pkg.spec.json' },
    { file: 'specs/other/other.spec.json' },
    { file: 'specs/loose.json' },
  ],
} as unknown as Project;

describe('workingFilesOf', () => {
  it('lists the images in order and reads them', async () => {
    const files = workingFilesOf(folder(), () => project);
    expect(await files.listFiles('images')).toEqual(['images/a.png', 'images/b.png']);
    expect(await (await files.readFile('images/a.png'))?.text()).toBe('a');
    expect(await files.readFile('mapping.json')).toBeNull();
  });

  it('lists "specs" as a whole through the package folders of the project, which the storage refuses to list at the root', async () => {
    const files = workingFilesOf(folder(), () => project);
    expect(await files.listFiles('specs')).toEqual([
      'specs/other/other.spec.json',
      'specs/pkg/docs/readme.md',
      'specs/pkg/pkg.spec.json',
    ]);
    expect(await files.listFiles('specs/pkg')).toEqual([
      'specs/pkg/docs/readme.md',
      'specs/pkg/pkg.spec.json',
    ]);
    expect(await (await files.readFile('specs/pkg/docs/readme.md'))?.text()).toBe('# r');
  });

  it('lists nothing for "specs" without a project', async () => {
    const files = workingFilesOf(folder(), () => null);
    expect(await files.listFiles('specs')).toEqual([]);
  });
});
