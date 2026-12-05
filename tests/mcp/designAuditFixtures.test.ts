import { describe, expect, it } from 'vitest';
import { SCREEN_LIBRARIES, type ScreenLibrary } from '../support/screenLibraries';
import { auditFixture, runFixture } from './designAuditSupport';

// The design audit on the fixture screens of the shared libraries (stage #3587, decision 27). The checks that need
// a runner (spacing, contrast, type) have none yet in this phase, so only the accessibility codes can appear.

const ACCESSIBILITY_CODES = [
  'touch-target-small',
  'touch-target-overlap',
  'accessible-label-missing',
];

describe.each(SCREEN_LIBRARIES)(
  'the design audit on the fixture screens of $id',
  (lib: ScreenLibrary) => {
    it('Team audits with no error, picks the library and gives only accessibility findings', async () => {
      const containers = await auditFixture(lib, lib.screens.team);
      expect(containers).toHaveLength(4);
      for (const { containerId, audit } of containers) {
        expect(audit.library.spec, containerId).toBe(lib.id);
        expect(
          audit.findings.every((f) => ACCESSIBILITY_CODES.includes(f.check)),
          JSON.stringify(audit.findings),
        ).toBe(true);
        expect(audit.skipped.every((s) => s.reason !== 'no-instances')).toBe(true);
      }
    });

    it('Team has no must finding of accessibility on its main screen', async () => {
      const [main] = await auditFixture(lib, lib.screens.team);
      expect(main!.audit.findings).toEqual([]);
    });
  },
);

describe('the known finding batch of the rich library', () => {
  const ui = SCREEN_LIBRARIES.find((l) => l.id === 'ui')!;

  it('gives its touch-target-small as a finding of layout.touch-target, severity must', async () => {
    const { containers, project } = await runFixture(ui, ui.screens.finding!);
    expect(containers).toHaveLength(1);
    const { audit } = containers[0]!;
    expect(audit.library.spec).toBe('ui');
    const small = audit.findings.filter((f) => f.check === 'touch-target-small');
    expect(small).toHaveLength(2);
    const links = project.annotations
      .filter((a) => a.type?.typeId === 'link')
      .map((a) => a.markingId);
    expect(small.map((f) => f.markings[0]).sort()).toEqual([...links].sort());
    for (const f of small) {
      expect(f.rule).toBe('layout.touch-target');
      expect(f.severity).toBe('must');
      expect(f.measured).toHaveProperty('size.height', 20);
      expect(f.expected).toEqual({ min: { width: 24, height: 24 } });
      expect(f.measured).toHaveProperty('blockedBy');
    }
    expect(audit.findings.every((f) => ACCESSIBILITY_CODES.includes(f.check))).toBe(true);
  });
});
