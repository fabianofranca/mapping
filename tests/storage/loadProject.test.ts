// @vitest-environment node
import { withoutNames } from '../../src/utils/problemText';
import { describe, expect, it } from 'vitest';
import { createIconPack, serialize, serializeIconPack } from '../../src/model';
import type { IconSet } from '../../src/model/components/icons';
import { createFolderStorage } from '../../src/storage/folder';
import { loadProject } from '../../src/storage/loadProject';
import { clearReportedErrors, reportedErrors } from '../../src/utils/report';
import { emptyProject, sampleProject } from '../model/fixtures';
import { loadExample } from '../model/specFixtures';
import { MemoryDirectory } from './memoryFs';

describe('loadProject', () => {
  it('reads mapping.json and returns the project and the original text', async () => {
    const root = new MemoryDirectory('p');
    const text = serialize({ ...sampleProject(), revision: 3 });
    root.put('mapping.json', text);
    const loaded = await loadProject(createFolderStorage(root));
    expect(loaded).toMatchObject({ ok: true, readOnly: false, migratedFrom: null, text });
    expect(loaded.ok && loaded.project.revision).toBe(3);
  });

  it('without mapping.json: not-found', async () => {
    const loaded = await loadProject(createFolderStorage(new MemoryDirectory('p')));
    expect(loaded).toEqual({ ok: false, error: 'not-found' });
  });

  it('invalid JSON: invalid-json', async () => {
    const root = new MemoryDirectory('p');
    root.put('mapping.json', '{ nothing');
    expect(await loadProject(createFolderStorage(root))).toEqual({
      ok: false,
      error: 'invalid-json',
    });
  });

  it('an old schema file is migrated and reports the source version', async () => {
    const root = new MemoryDirectory('p');
    const v5 = JSON.parse(serialize(emptyProject())) as Record<string, unknown>;
    v5.schemaVersion = 5;
    delete v5.revision;
    root.put('mapping.json', JSON.stringify(v5));
    const loaded = await loadProject(createFolderStorage(root));
    expect(loaded.ok && loaded.migratedFrom).toBe(5);
    expect(loaded.ok && loaded.project.revision).toBe(0);
  });

  it('reads the specs/ copies cited by the project', async () => {
    const root = new MemoryDirectory('p');
    const sdui = loadExample('sdui');
    const { applySpecialization } = await import('../../src/model');
    const project = applySpecialization(emptyProject(), sdui);
    root.put('mapping.json', serialize(project));
    root.put('specs/sdui.json', JSON.stringify(sdui));
    const loaded = await loadProject(createFolderStorage(root));
    expect(loaded.ok && loaded.project.specializations).toHaveLength(1);
  });

  describe('icon packs', () => {
    const set: IconSet = {
      viewBox: [24, 24],
      icons: { dot: { paths: [{ d: 'M2 2h4v4H2z' }] } },
    };
    const withPack = (id = 'brand') =>
      createIconPack(emptyProject(), { id, name: `Pack ${id}`, icons: set });

    it('fills the icons of each pack from icons/<id>.json', async () => {
      const root = new MemoryDirectory('p');
      const project = withPack();
      root.put('mapping.json', serialize(project));
      root.put('icons/brand.json', serializeIconPack(project.iconPacks![0]!.icons!));
      const loaded = await loadProject(createFolderStorage(root));
      expect(loaded.ok && loaded.project.iconPacks).toEqual(project.iconPacks);
      expect(loaded.ok && loaded.project.iconPacks?.[0]?.icons?.icons.dot).toBeDefined();
    });

    it('a missing pack file opens the project with an empty pack and reports it', async () => {
      clearReportedErrors();
      const root = new MemoryDirectory('p');
      root.put('mapping.json', serialize(withPack()));
      const loaded = await loadProject(createFolderStorage(root));
      expect(loaded.ok && loaded.project.iconPacks?.[0]).toMatchObject({
        id: 'brand',
        file: 'icons/brand.json',
        icons: null,
      });
      const [error] = reportedErrors.value;
      expect(error?.context).toBe('open.readIconPack');
      expect(error?.message).toContain('unreadable icon pack "brand" (icons/brand.json)');
    });

    it('an invalid pack file opens the project with an empty pack and reports it', async () => {
      clearReportedErrors();
      const root = new MemoryDirectory('p');
      root.put('mapping.json', serialize(withPack()));
      root.put('icons/brand.json', '{ not json');
      const loaded = await loadProject(createFolderStorage(root));
      expect(loaded.ok && loaded.project.iconPacks?.[0]?.icons).toBeNull();
      expect(reportedErrors.value.map((e) => e.context)).toEqual(['open.readIconPack']);
      expect(reportedErrors.value[0]?.message).toContain('unreadable icon pack');
    });

    it.each([
      [
        'an icon with no paths',
        { 'acme-logo': { paths: [] } },
        'icons."<text>".paths: expected a non-empty list of paths',
      ],
      [
        'an unknown key and a bad name',
        { 'Acme: Logo': { paths: [{ d: 'M0 0' }] } },
        'icons."<text>": invalid name; use [a-z0-9][a-z0-9-_]*',
      ],
      [
        'an unknown key',
        { 'acme-logo': { quokka: 1, paths: [{ d: 'M0 0' }] } },
        'icons."<text>"."<text>": unknown key: "<text>"',
      ],
    ])('CL1.24: %s: the copied text has no icon name', async (_, icons, expected) => {
      clearReportedErrors();
      const root = new MemoryDirectory('p');
      root.put('mapping.json', serialize(withPack()));
      root.put(
        'icons/brand.json',
        JSON.stringify({
          format: 'mapping-icons',
          formatVersion: 4,
          viewBox: [24, 24],
          icons,
        }),
      );
      await loadProject(createFolderStorage(root));
      expect(withoutNames(reportedErrors.value[0]?.message ?? '')).toBe(
        `unreadable icon pack "<text>" (icons/<name>.json): ${expected}`,
      );
    });

    it('CL1.24: invalid JSON: the snippet of the file is not copied', async () => {
      clearReportedErrors();
      const root = new MemoryDirectory('p');
      root.put('mapping.json', serialize(withPack()));
      root.put('icons/brand.json', '{"Zebra": Quokka}');
      await loadProject(createFolderStorage(root));
      const copied = withoutNames(reportedErrors.value[0]?.message ?? '');
      expect(copied).not.toMatch(/Zebra|Quokka/);
      expect(copied).toContain('"<text>" is not valid JSON');
    });

    it('a read error counts as missing and is reported', async () => {
      clearReportedErrors();
      const root = new MemoryDirectory('p');
      root.put('mapping.json', serialize(withPack()));
      const storage = {
        ...createFolderStorage(root),
        readIconPack: () => Promise.reject(new Error('disk gone')),
      };
      const loaded = await loadProject(storage);
      expect(loaded.ok && loaded.project.iconPacks?.[0]?.icons).toBeNull();
      expect(reportedErrors.value.some((e) => e.message.includes('disk gone'))).toBe(
        true,
      );
    });

    it('a project without packs reads no icons file', async () => {
      const root = new MemoryDirectory('p');
      root.put('mapping.json', serialize(emptyProject()));
      const loaded = await loadProject(createFolderStorage(root));
      expect(loaded.ok && loaded.project.iconPacks).toBeUndefined();
    });
  });
});
