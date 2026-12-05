import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPerson, type Person } from '../../src/model';

// The module reads `localStorage` when imported: each test imports a fresh copy.
async function load() {
  vi.resetModules();
  return import('../../src/store/identity');
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('identity (name and e-mail of the device)', () => {
  it('starts without an identity and stores it in mapping.identity', async () => {
    const identity = await load();
    expect(identity.identity.value).toBeNull();
    expect(identity.setIdentity('  Marina Alves ', ' marina@example.com ')).toBe('ok');
    expect(identity.identity.value).toEqual({
      name: 'Marina Alves',
      email: 'marina@example.com',
    });
    expect(JSON.parse(localStorage.getItem('mapping.identity') ?? 'null')).toEqual({
      name: 'Marina Alves',
      email: 'marina@example.com',
    });
    // Another load (another visit) reads what was left.
    const again = await load();
    expect(again.identity.value?.email).toBe('marina@example.com');
  });

  it('checks the e-mail lightly (something@something) and requires a name', async () => {
    const { isValidEmail, setIdentity, identity } = await load();
    for (const ok of ['a@b', 'marina@example.com', 'a.b+c@d.e']) {
      expect(isValidEmail(ok)).toBe(true);
    }
    for (const bad of ['', 'a', '@b', 'a@', 'a b@c', 'a@b c', 'a@@b']) {
      expect(isValidEmail(bad)).toBe(false);
    }
    expect(setIdentity('', 'a@b')).toBe('invalid-name');
    expect(setIdentity('   ', 'a@b')).toBe('invalid-name');
    expect(setIdentity('Ana', 'ana')).toBe('invalid-email');
    expect(identity.value).toBeNull();
    expect(localStorage.getItem('mapping.identity')).toBeNull();
  });

  it('a corrupted or invalid stored value is discarded', async () => {
    for (const raw of [
      '{ not json',
      '[]',
      '{"name":"A"}',
      '{"name":"A","email":"none"}',
    ]) {
      localStorage.setItem('mapping.identity', raw);
      expect((await load()).identity.value).toBeNull();
    }
  });

  it('clearing deletes the identity', async () => {
    const { setIdentity, clearIdentity, identity } = await load();
    setIdentity('Ana', 'ana@example.com');
    clearIdentity();
    expect(identity.value).toBeNull();
    expect((await load()).identity.value).toBeNull();
  });

  it('with localStorage blocked nothing breaks: the identity only lasts this session', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const { setIdentity, identity } = await load();
    expect(identity.value).toBeNull();
    expect(setIdentity('Ana', 'ana@example.com')).toBe('ok');
    expect(identity.value?.name).toBe('Ana');
  });
});

function person(id: string, name: string, email: string): Person {
  return createPerson({ id, name, email, at: '2026-12-01T10:00:00.000Z' });
}

const ANA = person('ana', 'Ana Souza', 'ana@example.com');
const BIA = person('bia', 'Bia Lima', 'bia@example.com');

describe('the email chosen on this device (mapping.people.me)', () => {
  it('remembers one email per project and forgets it', async () => {
    const { rememberMe, rememberedEmail, forgetMe } = await load();
    expect(rememberedEmail('p1')).toBeNull();
    rememberMe('p1', 'ana@example.com');
    rememberMe('p2', 'bia@example.com');
    expect(rememberedEmail('p1')).toBe('ana@example.com');
    expect(rememberedEmail('p2')).toBe('bia@example.com');
    expect(JSON.parse(localStorage.getItem('mapping.people.me') ?? 'null')).toBeTruthy();
    forgetMe('p1');
    expect(rememberedEmail('p1')).toBeNull();
    expect(rememberedEmail('p2')).toBe('bia@example.com');
    // Another visit reads what was left.
    expect((await load()).rememberedEmail('p2')).toBe('bia@example.com');
  });

  it('keeps at most 200 projects: the least recently written goes first', async () => {
    const { rememberMe, rememberedEmail } = await load();
    for (let i = 0; i < 200; i++) rememberMe(`p${i}`, `u${i}@x`);
    rememberMe('p0', 'again@x'); // written again: now the most recent
    rememberMe('p200', 'u200@x');
    expect(rememberedEmail('p1')).toBeNull();
    expect(rememberedEmail('p0')).toBe('again@x');
    expect(rememberedEmail('p200')).toBe('u200@x');
    const stored: unknown = JSON.parse(localStorage.getItem('mapping.people.me') ?? '[]');
    expect(Array.isArray(stored) ? stored.length : -1).toBe(200);
  });

  it('a corrupted value is discarded and blocked storage does not break', async () => {
    localStorage.setItem('mapping.people.me', '{ not json');
    const { rememberedEmail, rememberMe } = await load();
    expect(rememberedEmail('p1')).toBeNull();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(() => rememberMe('p1', 'a@b')).not.toThrow();
  });
});

describe('the effective identity of the open project (decision 12)', () => {
  async function make(
    people: Person[],
    opts: { remember?: boolean; device?: { name: string; email: string } | null } = {},
  ) {
    const mod = await load();
    const list = signal<readonly Person[]>(people);
    const device = signal(opts.device ?? null);
    const who = mod.createProjectIdentity({
      projectId: 'p1',
      remember: opts.remember ?? true,
      people: list,
      device,
    });
    return { mod, who, list, device };
  }

  it('a project without people signs with the Settings identity and never asks', async () => {
    const { who } = await make([], { device: { name: 'Dev', email: 'dev@example.com' } });
    expect(who.effective.value).toEqual({ name: 'Dev', email: 'dev@example.com' });
    expect(who.needsChoice.value).toBe(false);
  });

  it('with people and nobody chosen it is null and asks', async () => {
    const { who } = await make([ANA, BIA], {
      device: { name: 'Dev', email: 'dev@example.com' },
    });
    expect(who.effective.value).toBeNull();
    expect(who.needsChoice.value).toBe(true);
  });

  it('the chosen profile signs with its current name and email', async () => {
    const { who, list } = await make([ANA, BIA]);
    who.choosePerson(BIA, true);
    expect(who.effective.value).toEqual({ name: 'Bia Lima', email: 'bia@example.com' });
    expect(who.needsChoice.value).toBe(false);
    // A renamed profile signs with the new name.
    list.value = [ANA, { ...BIA, name: 'Beatriz Lima' }];
    expect(who.effective.value?.name).toBe('Beatriz Lima');
  });

  it('remembering stores the email; not remembering clears any stored choice', async () => {
    const { mod, who } = await make([ANA, BIA]);
    who.choosePerson(ANA, true);
    expect(mod.rememberedEmail('p1')).toBe('ana@example.com');
    who.choosePerson(BIA, false);
    expect(mod.rememberedEmail('p1')).toBeNull();
    expect(who.effective.value?.email).toBe('bia@example.com');
  });

  it('a remembered email that matches a profile signs without asking', async () => {
    const first = await make([ANA, BIA]);
    first.who.choosePerson(ANA, true);
    const again = await make([ANA, BIA]);
    expect(again.who.effective.value?.email).toBe('ana@example.com');
    expect(again.who.needsChoice.value).toBe(false);
  });

  it('a remembered email that matches no profile any more asks again', async () => {
    const first = await make([ANA, BIA]);
    first.who.choosePerson(ANA, true);
    const again = await make([BIA]);
    expect(again.who.effective.value).toBeNull();
    expect(again.who.needsChoice.value).toBe(true);
  });

  it('an author without a profile signs with its name and email, with nothing written', async () => {
    const { who } = await make([ANA]);
    who.chooseAuthor({ name: 'Carlos', email: 'carlos@example.com' }, false);
    expect(who.effective.value).toEqual({ name: 'Carlos', email: 'carlos@example.com' });
    expect(who.needsChoice.value).toBe(false);
  });

  it('"Just read for now" leaves it with no identity and stops asking', async () => {
    const { who } = await make([ANA], {
      device: { name: 'Dev', email: 'dev@example.com' },
    });
    who.readOnlyForNow();
    expect(who.effective.value).toBeNull();
    expect(who.needsChoice.value).toBe(false);
  });

  it('a History view (remember: false) neither reads nor writes the device memory', async () => {
    const seed = await make([ANA]);
    seed.who.choosePerson(ANA, true);
    const { mod, who } = await make([ANA, BIA], { remember: false });
    expect(who.effective.value).toBeNull();
    who.choosePerson(BIA, true);
    expect(mod.rememberedEmail('p1')).toBe('ana@example.com');
  });

  it('the chosen profile vanishing makes it ask again', async () => {
    const { who, list } = await make([ANA, BIA]);
    who.choosePerson(BIA, false);
    list.value = [ANA];
    expect(who.effective.value).toBeNull();
    expect(who.needsChoice.value).toBe(true);
  });

  it('the first profile created in a project without people becomes the chosen one', async () => {
    const { who, list } = await make([], {
      device: { name: 'Dev', email: 'dev@example.com' },
    });
    who.choosePerson(ANA, true);
    list.value = [ANA];
    expect(who.effective.value).toEqual({ name: 'Ana Souza', email: 'ana@example.com' });
  });

  it('an author without a profile who was remembered signs again after a reload', async () => {
    const first = await make([ANA]);
    first.who.chooseAuthor({ name: 'Carlos', email: 'Carlos@Example.com' }, true);
    const again = await make([ANA]);
    expect(again.who.effective.value).toEqual({
      name: 'Carlos',
      email: 'Carlos@Example.com',
    });
    expect(again.who.needsChoice.value).toBe(false);
  });

  it('keeps signing as the chosen profile when its email is edited', async () => {
    const { who, list } = await make([ANA, BIA]);
    who.choosePerson(ANA, false);
    list.value = [{ ...ANA, email: 'ana.souza@example.com' }, BIA];
    expect(who.effective.value).toEqual({
      name: 'Ana Souza',
      email: 'ana.souza@example.com',
    });
    expect(who.needsChoice.value).toBe(false);
  });
  it("re-keeps the remembered email when the signed-in profile's email is edited", async () => {
    const first = await make([ANA, BIA]);
    first.who.choosePerson(ANA, true);
    const edited = { ...ANA, email: 'ana.souza@example.com' };
    first.list.value = [edited, BIA];
    first.who.profileEdited(ANA, edited);
    expect(first.mod.rememberedEmail('p1')).toBe('ana.souza@example.com');
    expect(first.who.effective.value?.email).toBe('ana.souza@example.com');
    // After a reload the device still finds the profile.
    const again = await make([edited, BIA]);
    expect(again.who.effective.value).toEqual({
      name: 'Ana Souza',
      email: 'ana.souza@example.com',
    });
    expect(again.who.needsChoice.value).toBe(false);
  });

  it('follows an email edit of a profile that was only remembered by email (after a reload)', async () => {
    const first = await make([ANA]);
    first.who.choosePerson(ANA, true);
    const again = await make([ANA]);
    const edited = { ...ANA, email: 'ana.souza@example.com' };
    again.list.value = [edited];
    expect(again.who.effective.value).toBeNull();
    again.who.profileEdited(ANA, edited);
    expect(again.who.effective.value?.email).toBe('ana.souza@example.com');
    expect(again.mod.rememberedEmail('p1')).toBe('ana.souza@example.com');
  });

  it('an email edit keeps an ephemeral choice ephemeral and ignores other profiles', async () => {
    const { mod, who, list } = await make([ANA, BIA]);
    who.choosePerson(ANA, false);
    const editedBia = { ...BIA, email: 'bia.new@example.com' };
    list.value = [ANA, editedBia];
    who.profileEdited(BIA, editedBia);
    expect(who.effective.value?.email).toBe(ANA.email);
    expect(mod.rememberedEmail('p1')).toBeNull();
    const editedAna = { ...ANA, email: 'ana.souza@example.com' };
    list.value = [editedAna, editedBia];
    who.profileEdited(ANA, editedAna);
    expect(who.effective.value?.email).toBe('ana.souza@example.com');
    expect(mod.rememberedEmail('p1')).toBeNull();
  });
});
