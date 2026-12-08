import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHARED_PATH,
  SHARED_FORMAT_VERSION,
  SHARED_ID_RE,
  SHARED_LINK_FILE,
  SHARED_LINK_FORMAT,
  SHARED_MARKER_FILE,
  SHARED_MARKER_FORMAT,
  createSharedMarker,
  isValidSharedPath,
  normalizeSharedPath,
  parseSharedLinkText,
  parseSharedMarkerText,
  serializeSharedLink,
  serializeSharedMarker,
  type SharedLink,
  type SharedMarker,
} from '../../src/model';

const ID = '3f0b1c9e-6d2a-4c4e-9a51-7c8e2d1f0a64';
const AT = '2026-12-06T10:00:00.000Z';

function link(overrides: Partial<SharedLink> = {}): SharedLink {
  return {
    format: 'mapping-shared-link',
    formatVersion: 1,
    id: ID,
    path: '../../shared',
    ...overrides,
  };
}

function marker(overrides: Partial<SharedMarker> = {}): SharedMarker {
  return {
    format: 'mapping-shared',
    formatVersion: 1,
    id: ID,
    createdAt: AT,
    ...overrides,
  };
}

function linkErrors(text: string): string[] {
  const r = parseSharedLinkText(text);
  if (r.ok) throw new Error('expected an error');
  return r.errors;
}

function markerErrors(text: string): string[] {
  const r = parseSharedMarkerText(text);
  if (r.ok) throw new Error('expected an error');
  return r.errors;
}

describe('constants', () => {
  it('names the files, formats and the default path', () => {
    expect(SHARED_LINK_FILE).toBe('shared.json');
    expect(SHARED_MARKER_FILE).toBe('mapping-shared.json');
    expect(SHARED_LINK_FORMAT).toBe('mapping-shared-link');
    expect(SHARED_MARKER_FORMAT).toBe('mapping-shared');
    expect(SHARED_FORMAT_VERSION).toBe(1);
    expect(DEFAULT_SHARED_PATH).toBe('../../shared');
    expect(isValidSharedPath(DEFAULT_SHARED_PATH)).toBe(true);
  });

  it('SHARED_ID_RE follows the id rule: [A-Za-z0-9._-], no leading dot, at most 64 characters', () => {
    expect(SHARED_ID_RE.test(ID)).toBe(true);
    expect(SHARED_ID_RE.test('a')).toBe(true);
    expect(SHARED_ID_RE.test('a'.repeat(64))).toBe(true);
    expect(SHARED_ID_RE.test('a'.repeat(65))).toBe(false);
    expect(SHARED_ID_RE.test('.hidden')).toBe(false);
    expect(SHARED_ID_RE.test('')).toBe(false);
    expect(SHARED_ID_RE.test('a b')).toBe(false);
    expect(SHARED_ID_RE.test('a/b')).toBe(false);
  });
});

describe('the path rule', () => {
  it.each([
    '../shared',
    '../../shared',
    '../../team/shared',
    '../../shared/',
    '../../../a/b/c',
  ])('accepts %s', (path) => {
    expect(isValidSharedPath(path)).toBe(true);
  });

  it.each([
    ['shared'],
    ['./shared'],
    ['..'],
    ['../..'],
    ['../a/../b'],
    ['../a//b'],
    ['../../shared//'],
    ['..\\shared'],
    ['C:/x'],
    ['/abs'],
    ['../sha\u0000red'],
    ['../sha\nred'],
    ['../sha\u007fred'],
    ['../a/./b'],
    [''],
    ['/'],
    ['../' + 'a'.repeat(1022)],
  ])('rejects %j', (path) => {
    expect(isValidSharedPath(path)).toBe(false);
  });

  it('accepts exactly 1024 characters and rejects 1025', () => {
    const ok = '../' + 'a'.repeat(1021);
    expect(ok).toHaveLength(1024);
    expect(isValidSharedPath(ok)).toBe(true);
    expect(isValidSharedPath(ok + 'a')).toBe(false);
  });

  it('normalizeSharedPath drops one trailing slash and keeps the rest', () => {
    expect(normalizeSharedPath('../../shared/')).toBe('../../shared');
    expect(normalizeSharedPath('../../shared')).toBe('../../shared');
    expect(normalizeSharedPath('../a/b/')).toBe('../a/b');
  });
});

describe('the declaration (mapping-shared-link)', () => {
  it('round trips through its canonical text', () => {
    const text = serializeSharedLink(link());
    const r = parseSharedLinkText(text);
    expect(r).toEqual({ ok: true, link: link() });
    expect(serializeSharedLink((r as { link: SharedLink }).link)).toBe(text);
  });

  it('writes the keys in order, with 2-space indentation and a final line break', () => {
    expect(serializeSharedLink(link())).toBe(
      '{\n  "format": "mapping-shared-link",\n  "formatVersion": 1,\n' +
        `  "id": "${ID}",\n  "path": "../../shared"\n}\n`,
    );
  });

  it('drops unknown fields on read', () => {
    const text = JSON.stringify({ ...link(), extra: 1, nested: { a: 2 } });
    const r = parseSharedLinkText(text);
    expect(r).toEqual({ ok: true, link: link() });
  });

  it('normalizes the path on read (trailing slash)', () => {
    const r = parseSharedLinkText(JSON.stringify(link({ path: '../../shared/' })));
    expect(r).toEqual({ ok: true, link: link({ path: '../../shared' }) });
  });

  it('serializes the normalized path', () => {
    expect(serializeSharedLink(link({ path: '../../shared/' }))).toContain(
      '"path": "../../shared"\n',
    );
  });

  it('reports invalid JSON', () => {
    const [error] = linkErrors('{ nope');
    expect(error).toMatch(/^invalid JSON: /);
  });

  it('reports the wrong format', () => {
    expect(
      linkErrors(JSON.stringify(link({ format: 'mapping-shared' as never }))),
    ).toEqual(['format: must be "mapping-shared-link"']);
  });

  it('reports the wrong formatVersion', () => {
    expect(linkErrors(JSON.stringify({ ...link(), formatVersion: 2 }))).toEqual([
      'formatVersion: must be 1',
    ]);
  });

  it('reports an invalid id', () => {
    const expected = ['id: invalid id; use [A-Za-z0-9._-], not starting with a dot'];
    expect(linkErrors(JSON.stringify(link({ id: '.x' })))).toEqual(expected);
    expect(linkErrors(JSON.stringify(link({ id: 'a/b' })))).toEqual(expected);
    expect(linkErrors(JSON.stringify(link({ id: 'a'.repeat(65) })))).toEqual(expected);
  });

  it('reports an invalid path', () => {
    const expected = [
      'path: invalid path; use a relative path that leaves the project, like ../../shared',
    ];
    expect(linkErrors(JSON.stringify(link({ path: 'shared' })))).toEqual(expected);
    expect(linkErrors(JSON.stringify(link({ path: '/abs' })))).toEqual(expected);
    expect(linkErrors(JSON.stringify(link({ path: '..' })))).toEqual(expected);
  });

  it('reports a non-string path as an invalid path', () => {
    expect(linkErrors(JSON.stringify({ ...link(), path: 3 }))).toEqual([
      'path: invalid path; use a relative path that leaves the project, like ../../shared',
    ]);
  });

  it('reports every error at once', () => {
    const errors = linkErrors(
      JSON.stringify({ format: 'x', formatVersion: 9, id: '.', path: '' }),
    );
    expect(errors).toHaveLength(4);
    expect(errors.map((e) => e.split(':')[0])).toEqual([
      'format',
      'formatVersion',
      'id',
      'path',
    ]);
  });

  it('refuses a document that is not an object', () => {
    expect(parseSharedLinkText('[]').ok).toBe(false);
    expect(parseSharedLinkText('null').ok).toBe(false);
    expect(parseSharedLinkText('"x"').ok).toBe(false);
  });

  it('requires every field', () => {
    const { path: _path, ...rest } = link();
    void _path;
    const r = parseSharedLinkText(JSON.stringify(rest));
    expect(r.ok).toBe(false);
  });
});

describe('the marker (mapping-shared)', () => {
  it('round trips through its canonical text', () => {
    const text = serializeSharedMarker(marker());
    const r = parseSharedMarkerText(text);
    expect(r).toEqual({ ok: true, marker: marker() });
    expect(serializeSharedMarker((r as { marker: SharedMarker }).marker)).toBe(text);
  });

  it('writes the keys in order, with 2-space indentation and a final line break', () => {
    expect(serializeSharedMarker(marker())).toBe(
      '{\n  "format": "mapping-shared",\n  "formatVersion": 1,\n' +
        `  "id": "${ID}",\n  "createdAt": "${AT}"\n}\n`,
    );
  });

  it('drops unknown fields on read', () => {
    const r = parseSharedMarkerText(JSON.stringify({ ...marker(), team: 'x' }));
    expect(r).toEqual({ ok: true, marker: marker() });
  });

  it('normalizes a date with an offset to UTC', () => {
    const r = parseSharedMarkerText(
      JSON.stringify(marker({ createdAt: '2026-12-06T12:00:00.000+02:00' })),
    );
    expect(r).toEqual({ ok: true, marker: marker() });
  });

  it('reports invalid JSON', () => {
    expect(markerErrors('')[0]).toMatch(/^invalid JSON: /);
  });

  it('reports the wrong format', () => {
    expect(
      markerErrors(JSON.stringify(marker({ format: 'mapping-shared-link' as never }))),
    ).toEqual(['format: must be "mapping-shared"']);
  });

  it('reports the wrong formatVersion', () => {
    expect(markerErrors(JSON.stringify({ ...marker(), formatVersion: 0 }))).toEqual([
      'formatVersion: must be 1',
    ]);
  });

  it('reports an invalid id', () => {
    expect(markerErrors(JSON.stringify(marker({ id: '.x' })))).toEqual([
      'id: invalid id; use [A-Za-z0-9._-], not starting with a dot',
    ]);
  });

  it('reports an invalid date', () => {
    expect(markerErrors(JSON.stringify(marker({ createdAt: 'yesterday' })))).toEqual([
      'createdAt: invalid date; use ISO 8601 (UTC)',
    ]);
  });

  it('does not carry a path', () => {
    const r = parseSharedMarkerText(JSON.stringify({ ...marker(), path: '../x' }));
    expect(r).toEqual({ ok: true, marker: marker() });
  });
});

describe('createSharedMarker', () => {
  it('builds the marker of a new shared folder', () => {
    expect(createSharedMarker({ id: ID, at: AT })).toEqual(marker());
  });

  it('normalizes the date', () => {
    expect(
      createSharedMarker({ id: ID, at: '2026-12-06T12:00:00.000+02:00' }).createdAt,
    ).toBe(AT);
  });

  it('refuses an invalid id or date', () => {
    expect(() => createSharedMarker({ id: '.x', at: AT })).toThrow(/id: invalid id/);
    expect(() => createSharedMarker({ id: ID, at: 'nope' })).toThrow(
      /createdAt: invalid date/,
    );
  });
});
