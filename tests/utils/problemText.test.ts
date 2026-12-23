// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { messagePath, quotedName } from '../../src/model/quotedName';
import { readRestoreCopies } from '../../src/store/restoreFiles';
import { reportPersonProblem } from '../../src/storage/loadPeople';
import { withoutNames } from '../../src/utils/problemText';
import { clearReportedErrors, reportedErrors } from '../../src/utils/report';

describe('withoutNames: addresses', () => {
  it.each([
    'http://intranet.acme.test/Zebrafish/a.png?token=1',
    'https://cdn.acme.test/x',
    'data:image/png;base64,iVBORw0KGgo=',
    'blob:https://acme.test/6f1c',
    'file:///C:/Users/Ana/My Photos/a.png',
  ])('replaces %s', (address) => {
    expect(withoutNames(`could not load ${address}`)).toBe('could not load <address>');
  });

  it('keeps the punctuation after an address', () => {
    expect(withoutNames('GET https://acme.test/Zebrafish: 404')).toBe(
      'GET <address>: 404',
    );
  });
});

describe('withoutNames: quoted text', () => {
  it('replaces straight and curly double quotes', () => {
    expect(withoutNames('layer "Zebrafish Plan" is gone')).toBe('layer "<text>" is gone');
    expect(withoutNames('layer “Zebrafish” and “Quokka” are gone')).toBe(
      'layer "<text>" and "<text>" are gone',
    );
  });

  it('keeps text between single quotes: it is code', () => {
    const text = "Cannot read properties of undefined (reading 'x')";
    expect(withoutNames(text)).toBe(text);
  });
});

describe('withoutNames: project paths and file names', () => {
  it.each([
    ['people/ana.json', 'people/<name>.json'],
    ['specs/notes/notes.spec.json', 'specs/<name>/<name>.json'],
    ['comments/resolved/zebrafish.json', 'comments/resolved/<name>.json'],
    ['icons/brand.json', 'icons/<name>.json'],
    ['images/Acme/front.PNG', 'images/<name>/<name>.PNG'],
    ['Zebrafish.woff2', '<name>.woff2'],
    ['Acme Corp/Quokka/logo', '<name>/<name>/<name>'],
    ['..\\Acme\\logo.svg', '..\\<name>\\<name>.svg'],
  ])('%s', (path, expected) => {
    expect(withoutNames(`invalid path: ${path}`)).toBe(`invalid path: ${expected}`);
  });

  it('keeps an id in a path', () => {
    const uuid = '1a2b3c4d-1111-4222-8333-123456789abc';
    expect(withoutNames(`cannot read proposals/${uuid}/proposal.json`)).toBe(
      `cannot read proposals/${uuid}/<name>.json`,
    );
    expect(
      withoutNames('cannot read proposals/merge-20261001-120000-0a1b/proposal.json'),
    ).toBe('cannot read proposals/merge-20261001-120000-0a1b/<name>.json');
  });

  it('replaces names with spaces, parentheses and apostrophes', () => {
    expect(withoutNames('image file missing: My Holiday Photo (2).png')).toBe(
      'image file missing: <name>.png',
    );
    expect(withoutNames("image file missing: images/Ana's login screen.jpg")).toBe(
      'image file missing: images/<name>.jpg',
    );
    expect(withoutNames('image file missing: Login (old).png')).toBe(
      'image file missing: <name>.png',
    );
    expect(withoutNames('read failed (images/a.png)')).toBe(
      'read failed (images/<name>.png)',
    );
    expect(withoutNames('cannot read images/Login Screen.png at the commit')).toBe(
      'cannot read images/<name>.png at the commit',
    );
  });
});

describe('withoutNames: texts it leaves alone', () => {
  it.each([
    "TypeError: Cannot read properties of undefined (reading 'x')",
    'NotAllowedError: The request is not allowed by the user agent.',
    'storage sem copyId (folder)',
    'paste refused: container-missing',
    'icon pack 1a2b3c4d: missing',
    '[object Object]',
    'version 1.2.3 is newer',
  ])('%s', (text) => {
    expect(withoutNames(text)).toBe(text);
  });
});

describe('names that the message source quotes', () => {
  it('quotes a name, with its own double quotes turned single', () => {
    expect(quotedName('a "b" “c”')).toBe(`"a 'b' 'c'"`);
    expect(withoutNames(quotedName('The "Quokka" one'))).toBe('"<text>"');
  });

  it.each(['images/a.png', 'Login (old).png', "images/Ana's login.png", 'My Photo.png'])(
    'leaves the path %s as it is',
    (path) => {
      expect(messagePath(path)).toBe(path);
    },
  );

  it.each([
    'Login, Acme.png',
    'Login: Acme.png',
    'a;Acme=1.png',
    'Acme [v2].png',
    'Acme) (x.png',
    "Acme' x.png",
    'images/Acme, Inc/front.png',
  ])('the path %s leaves no part of it', (path) => {
    expect(withoutNames(`File too large: ${messagePath(path)}`)).toBe(
      'File too large: "<text>"',
    );
  });

  it('CL1.25: a file missing at a commit', async () => {
    clearReportedErrors();
    const files = { readFile: () => Promise.resolve(null) };
    await readRestoreCopies(
      files,
      [{ from: 'images/Login, Acme.png', to: 'a' }],
      new Map(),
    );
    expect(withoutNames(reportedErrors.value.at(-1)?.message ?? '')).toBe(
      'cannot read "<text>" at the commit',
    );
  });

  it('CL1.25: a person problem under a shared folder with a comma in its path', () => {
    clearReportedErrors();
    reportPersonProblem({ id: 'ana', errors: ['id: required'] }, '../Acme, Inc');
    expect(withoutNames(reportedErrors.value.at(-1)?.message ?? '')).not.toContain(
      'Acme',
    );
  });
});
