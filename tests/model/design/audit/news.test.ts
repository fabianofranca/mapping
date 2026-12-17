// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  addContainer,
  createMarking,
  setContainerDensity,
  setMarkingRect,
  type DesignAudit,
  type DesignFinding,
  type Project,
} from '../../../../src/model';
import {
  PLAN_DESIGN_CHECKS,
  changedContainers,
  changedMarkings,
  containerNews,
  inPlanOrder,
} from '../../../../src/model/design/audit/news';
import { DESIGN_CHECKS } from '../../../../src/model/design/audit/checks';
import { ACCESSIBILITY_CHECKS } from '../../../../src/model/design/audit/accessibility';
import { NOW } from '../../fixtures';
import { projectWithLayer } from '../../../support/projectWithLayer';

// The new findings of a change (stage #3587, DA6, decision 20; moved to the model in #3637, phase A2): the markings
// and containers a change touched, the findings each has now that it did not have before, and their order.

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const M = 'dddddddd-0000-4000-8000-000000000004';
const N = 'eeeeeeee-0000-4000-8000-000000000005';

function base(): Project {
  let p = projectWithLayer({
    name: 'News',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-0000000000aa',
      name: 'L',
      color: '#D32F2F',
    },
  });
  for (const id of [A, B]) {
    p = addContainer(p, {
      id,
      file: `images/${id.slice(0, 2)}.png`,
      width: 100,
      height: 100,
    });
  }
  p = createMarking(p, {
    id: M,
    containerId: A,
    rect: { x: 0, y: 0, width: 10, height: 10 },
    name: 'm',
  });
  return createMarking(p, {
    id: N,
    containerId: A,
    rect: { x: 20, y: 20, width: 10, height: 10 },
    name: 'n',
  });
}

describe('changedMarkings', () => {
  it('names a moved marking and leaves the others out', () => {
    const before = base();
    const after = setMarkingRect(before, M, { x: 5, y: 5, width: 10, height: 10 });
    expect([...changedMarkings(before, after)]).toEqual([M]);
  });

  it('a deleted marking is not in the set (it is gone), but its container is still changed', () => {
    const before = base();
    const after = { ...before, markings: before.markings.filter((m) => m.id !== M) };
    expect(changedMarkings(before, after).has(M)).toBe(false);
    expect(changedContainers(before, after, new Set())).toEqual([A]);
  });

  it('a container whose density changed touches every marking in it', () => {
    const before = base();
    const after = setContainerDensity(before, A, 2);
    expect([...changedMarkings(before, after)].sort()).toEqual([M, N].sort());
  });
});

describe('changedContainers', () => {
  it('a marking that moved names its container', () => {
    const before = base();
    const after = setMarkingRect(before, M, { x: 5, y: 5, width: 10, height: 10 });
    expect(changedContainers(before, after, changedMarkings(before, after))).toEqual([A]);
  });

  it('a container resized is changed even without a marking', () => {
    const before = base();
    const after = {
      ...before,
      containers: before.containers.map((c) => (c.id === B ? { ...c, width: 200 } : c)),
    };
    expect(changedContainers(before, after, new Set())).toEqual([B]);
  });

  it('a container whose density changed is changed', () => {
    const before = base();
    const after = setContainerDensity(before, B, 2);
    expect(changedContainers(before, after, new Set())).toEqual([B]);
  });

  it('a new container is changed; an untouched project changes none', () => {
    const before = base();
    const C = 'cccccccc-0000-4000-8000-000000000003';
    const after = addContainer(before, {
      id: C,
      file: 'images/cc.png',
      width: 50,
      height: 50,
    });
    expect(changedContainers(before, after, new Set())).toEqual([C]);
    expect(changedContainers(before, before, new Set())).toEqual([]);
  });
});

function finding(
  check: string,
  severity: 'must' | 'should',
  ids: string[],
): DesignFinding {
  return {
    check,
    rule: `rule.${check}`,
    severity,
    markings: ids,
    measured: {},
    expected: {},
    message: 'm',
    messageText: { code: 'x', params: {}, text: 'm' },
    hint: 'h',
    hintText: { code: 'y', params: {}, text: 'h' },
  } as unknown as DesignFinding;
}

const auditOf = (
  findings: DesignFinding[],
  skipped: DesignAudit['skipped'] = [],
): DesignAudit =>
  ({ findings, skipped, library: { spec: null } }) as unknown as DesignAudit;

describe('containerNews', () => {
  const old = finding(DESIGN_CHECKS[0]!.code, 'should', [M]);
  const added = finding(DESIGN_CHECKS[0]!.code, 'should', [N]);

  it('lists the findings whose key the audit before did not have and counts the others as existing', () => {
    const news = containerNews(base(), A, auditOf([old, added]), () => auditOf([old]));
    expect(news.fresh).toEqual([added]);
    expect(news.existing).toBe(1);
  });

  it('a library entry whose sizes are not new keeps neither the sizes nor their text', () => {
    const entry = (extra: DesignFinding[]) => ({
      spec: 'ui',
      type: 'button',
      name: 'Button',
      instances: 1,
      findings: extra,
      sizes: [12, 14],
      sizesText: { code: 'design.library.sizes', params: {}, text: 's' },
    });
    const withEntries = (entries: unknown[]): DesignAudit =>
      ({
        findings: [],
        skipped: [],
        library: { spec: null, entries },
      }) as unknown as DesignAudit;
    const news = containerNews(base(), A, withEntries([entry([old])]), () =>
      withEntries([entry([])]),
    );
    expect(news.library).toHaveLength(1);
    expect(news.library[0]!.sizes).toEqual([]);
    expect(news.library[0]!.sizesText).toBeUndefined();
  });

  it('a library entry whose sizes appear only after the batch reports them as new', () => {
    const entry = (extra: DesignFinding[], sizes: number[]) => ({
      spec: 'ui',
      type: 'button',
      name: 'Button',
      instances: 1,
      findings: extra,
      sizes,
      ...(sizes.length > 0
        ? { sizesText: { code: 'design.library.sizes', params: {}, text: 's' } }
        : {}),
    });
    const withEntries = (entries: unknown[]): DesignAudit =>
      ({
        findings: [],
        skipped: [],
        library: { spec: null, entries },
      }) as unknown as DesignAudit;
    const news = containerNews(base(), A, withEntries([entry([old], [12, 14])]), () =>
      withEntries([entry([old], [])]),
    );
    expect(news.library).toHaveLength(1);
    expect(news.library[0]!.sizes).toEqual([12, 14]);
    expect(news.library[0]!.sizesText).toBeDefined();
  });

  it('a container that did not exist before has everything new and never runs the before audit', () => {
    const before = vi.fn(() => auditOf([old]));
    const news = containerNews(base(), 'zzzzzzzz', auditOf([old]), before);
    expect(news.fresh).toEqual([old]);
    expect(before).not.toHaveBeenCalled();
  });

  it('with no findings after, the before audit is not run', () => {
    const before = vi.fn(() => auditOf([old]));
    expect(containerNews(base(), A, auditOf([]), before)).toEqual({
      fresh: [],
      library: [],
      existing: 0,
      skipped: 0,
    });
    expect(before).not.toHaveBeenCalled();
  });

  it('counts skips except "no-instances"', () => {
    const skip = (reason: string) => ({ check: 'c', rule: 'r', reason }) as never;
    const news = containerNews(
      base(),
      A,
      auditOf([], [skip('no-instances'), skip('off'), skip('unknown-input')]),
      () => auditOf([]),
    );
    expect(news.skipped).toBe(2);
  });
});

describe('inPlanOrder and PLAN_DESIGN_CHECKS', () => {
  it('the plan runs every check but the accessibility ones', () => {
    expect(PLAN_DESIGN_CHECKS.some((c) => ACCESSIBILITY_CHECKS.has(c))).toBe(false);
    expect(PLAN_DESIGN_CHECKS.length).toBe(
      DESIGN_CHECKS.filter((c) => !ACCESSIBILITY_CHECKS.has(c.code)).length,
    );
  });

  it('puts every must before the should ones, then follows the order of the checks, stably', () => {
    const [c0, c1] = [DESIGN_CHECKS[0]!.code, DESIGN_CHECKS[1]!.code];
    const items = [
      { id: 1, finding: finding(c1, 'should', []) },
      { id: 2, finding: finding(c0, 'should', []) },
      { id: 3, finding: finding(c1, 'must', []) },
      { id: 4, finding: finding(c0, 'should', []) },
      { id: 5, finding: finding(c0, 'must', []) },
    ];
    expect(inPlanOrder(items).map((i) => i.id)).toEqual([5, 3, 2, 4, 1]);
  });
});
