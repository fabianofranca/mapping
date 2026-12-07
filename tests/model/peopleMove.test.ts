import { describe, expect, it } from 'vitest';
import { planPeopleMove, type Person } from '../../src/model';
import { deepFreeze } from './threadFixtures';

const OLD = '2026-12-01T10:00:00.000Z';
const MID = '2026-12-02T10:00:00.000Z';
const NEW = '2026-12-03T10:00:00.000Z';

function person(id: string, overrides: Partial<Person> = {}): Person {
  return {
    format: 'mapping-person',
    formatVersion: 1,
    id,
    name: `Name ${id}`,
    email: `${id}@example.com`,
    role: null,
    color: 'blue',
    photo: null,
    createdAt: OLD,
    updatedAt: MID,
    revision: 0,
    ...overrides,
  };
}

function ids(list: readonly Person[]): string[] {
  return list.map((p) => p.id);
}

describe('planPeopleMove', () => {
  it('copies a profile with no match, as it is', () => {
    const own = person('a');
    const plan = planPeopleMove([own], [person('z')]);
    expect(plan.copy).toEqual([own]);
    expect(plan.copy[0]).toBe(own);
    expect(plan.update).toEqual([]);
    expect(plan.drop).toEqual([]);
  });

  it('copies everything into an empty shared folder', () => {
    const plan = planPeopleMove([person('b'), person('a')], []);
    expect(ids(plan.copy)).toEqual(['a', 'b']);
  });

  it('plans nothing for an empty own list', () => {
    expect(planPeopleMove([], [person('a')])).toEqual({ copy: [], update: [], drop: [] });
  });

  describe('same id', () => {
    it('own older: drops', () => {
      const own = person('a', { updatedAt: OLD, name: 'Own' });
      const team = person('a', { updatedAt: NEW, name: 'Team' });
      const plan = planPeopleMove([own], [team]);
      expect(plan).toEqual({ copy: [], update: [], drop: [{ own, team }] });
    });

    it('own newer: updates', () => {
      const own = person('a', { updatedAt: NEW });
      const team = person('a', { updatedAt: OLD });
      const plan = planPeopleMove([own], [team]);
      expect(plan).toEqual({ copy: [], update: [{ own, team }], drop: [] });
    });

    it('tie: keeps the team (drops)', () => {
      const own = person('a', { updatedAt: MID, name: 'Own' });
      const team = person('a', { updatedAt: MID, name: 'Team' });
      const plan = planPeopleMove([own], [team]);
      expect(plan.drop).toEqual([{ own, team }]);
      expect(plan.update).toEqual([]);
    });

    it('matches by id even when the emails differ', () => {
      const own = person('a', { email: 'one@example.com', updatedAt: NEW });
      const team = person('a', { email: 'two@example.com', updatedAt: OLD });
      expect(planPeopleMove([own], [team]).update).toEqual([{ own, team }]);
    });

    it('compares the dates as instants, not as text', () => {
      const own = person('a', { updatedAt: '2026-12-02T12:00:00+02:00' });
      const team = person('a', { updatedAt: '2026-12-02T10:30:00Z' });
      // 10:00Z is older than 10:30Z
      expect(planPeopleMove([own], [team]).drop).toHaveLength(1);
    });
  });

  describe('email match', () => {
    it('own older: drops', () => {
      const own = person('a', { email: 'x@example.com', updatedAt: OLD });
      const team = person('t', { email: 'x@example.com', updatedAt: NEW });
      expect(planPeopleMove([own], [team]).drop).toEqual([{ own, team }]);
    });

    it('own newer: updates', () => {
      const own = person('a', { email: 'x@example.com', updatedAt: NEW });
      const team = person('t', { email: 'x@example.com', updatedAt: OLD });
      expect(planPeopleMove([own], [team]).update).toEqual([{ own, team }]);
    });

    it('tie: keeps the team (drops)', () => {
      const own = person('a', { email: 'x@example.com', updatedAt: MID });
      const team = person('t', { email: 'x@example.com', updatedAt: MID });
      expect(planPeopleMove([own], [team]).drop).toEqual([{ own, team }]);
    });

    it('ignores case and spaces in the email', () => {
      const own = person('a', { email: '  Marina@Example.COM ', updatedAt: NEW });
      const team = person('t', { email: 'marina@example.com', updatedAt: OLD });
      expect(planPeopleMove([own], [team]).update).toEqual([{ own, team }]);
    });

    it('prefers the id match over an email match', () => {
      const own = person('a', { email: 'x@example.com', updatedAt: NEW });
      const sameId = person('a', { email: 'other@example.com', updatedAt: OLD });
      const sameEmail = person('t', { email: 'x@example.com', updatedAt: OLD });
      const plan = planPeopleMove([own], [sameEmail, sameId]);
      expect(plan.update).toEqual([{ own, team: sameId }]);
    });

    it('with duplicated team emails, the profile that answers the email is the match', () => {
      const own = person('a', { email: 'x@example.com', updatedAt: NEW });
      const older = person('t1', { email: 'x@example.com', updatedAt: OLD });
      const newer = person('t2', { email: 'x@example.com', updatedAt: MID });
      // `peopleDirectory` answers with the latest updatedAt
      expect(planPeopleMove([own], [older, newer]).update).toEqual([
        { own, team: newer },
      ]);
    });
  });

  describe('two own profiles on one team profile', () => {
    it('only the newest may update; the other drops', () => {
      const team = person('t', { email: 'x@example.com', updatedAt: OLD });
      const first = person('a', { email: 'x@example.com', updatedAt: MID });
      const second = person('b', { email: 'x@example.com', updatedAt: NEW });
      const plan = planPeopleMove([first, second], [team]);
      expect(plan.update).toEqual([{ own: second, team }]);
      expect(plan.drop).toEqual([{ own: first, team }]);
      expect(plan.copy).toEqual([]);
    });

    it('a tie between the own ones keeps the smaller id', () => {
      const team = person('t', { email: 'x@example.com', updatedAt: OLD });
      const a = person('a', { email: 'x@example.com', updatedAt: NEW });
      const b = person('b', { email: 'x@example.com', updatedAt: NEW });
      const plan = planPeopleMove([b, a], [team]);
      expect(plan.update).toEqual([{ own: a, team }]);
      expect(plan.drop).toEqual([{ own: b, team }]);
    });

    it('when the newest own is not newer than the team, both drop', () => {
      const team = person('t', { email: 'x@example.com', updatedAt: NEW });
      const a = person('a', { email: 'x@example.com', updatedAt: OLD });
      const b = person('b', { email: 'x@example.com', updatedAt: MID });
      const plan = planPeopleMove([a, b], [team]);
      expect(plan.update).toEqual([]);
      expect(plan.drop).toEqual([
        { own: a, team },
        { own: b, team },
      ]);
    });

    it('one matched by id and one by email count as the same team profile', () => {
      const team = person('t', { email: 'x@example.com', updatedAt: OLD });
      const byId = person('t', { email: 'y@example.com', updatedAt: MID });
      const byEmail = person('b', { email: 'x@example.com', updatedAt: NEW });
      const plan = planPeopleMove([byId, byEmail], [team]);
      expect(plan.update).toEqual([{ own: byEmail, team }]);
      expect(plan.drop).toEqual([{ own: byId, team }]);
    });
  });

  describe('own duplicates with no match', () => {
    it('both are copied', () => {
      const a = person('a', { email: 'x@example.com' });
      const b = person('b', { email: 'X@example.com' });
      const plan = planPeopleMove([b, a], [person('z')]);
      expect(ids(plan.copy)).toEqual(['a', 'b']);
      expect(plan.update).toEqual([]);
      expect(plan.drop).toEqual([]);
    });
  });

  describe('every own profile lands in exactly one list, in id order', () => {
    it('mixes the three outcomes', () => {
      const teamA = person('a', { updatedAt: OLD });
      const teamC = person('c', { updatedAt: NEW });
      const team = [teamC, teamA];
      const ownD = person('d');
      const ownC = person('c', { updatedAt: OLD });
      const ownB = person('b');
      const ownA = person('a', { updatedAt: NEW });
      const plan = planPeopleMove([ownD, ownC, ownB, ownA], team);
      expect(ids(plan.copy)).toEqual(['b', 'd']);
      expect(plan.update.map((u) => u.own.id)).toEqual(['a']);
      expect(plan.drop.map((d) => d.own.id)).toEqual(['c']);
      const all = [
        ...plan.copy.map((p) => p.id),
        ...plan.update.map((u) => u.own.id),
        ...plan.drop.map((d) => d.own.id),
      ];
      expect(all.sort()).toEqual(['a', 'b', 'c', 'd']);
    });

    it('orders update and drop by the own id', () => {
      const teamB = person('b', { updatedAt: OLD });
      const teamA = person('a', { updatedAt: OLD });
      const plan = planPeopleMove(
        [person('b', { updatedAt: NEW }), person('a', { updatedAt: NEW })],
        [teamB, teamA],
      );
      expect(plan.update.map((u) => u.own.id)).toEqual(['a', 'b']);
    });
  });

  it('an update may leave two team profiles with one email: duplicates are read, not refused', () => {
    const own = person('a', { email: 'x@example.com', updatedAt: NEW });
    const sameId = person('a', { email: 'y@example.com', updatedAt: OLD });
    const holder = person('b', { email: 'x@example.com', updatedAt: OLD });
    const plan = planPeopleMove([own], [sameId, holder]);
    expect(plan.update).toEqual([{ own, team: sameId }]);
  });

  it('does not mutate its inputs', () => {
    const own = deepFreeze([person('b'), person('a', { updatedAt: NEW })]);
    const team = deepFreeze([person('a', { updatedAt: OLD })]);
    expect(() => planPeopleMove(own, team)).not.toThrow();
  });
});
