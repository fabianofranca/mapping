// @vitest-environment node
// Phase SC1 (stage #4927): a fix session runs a script check before a second product fix of the
// same retest finding, closes an unreproduced finding as `roteiro` when the check pins the ❌ on
// the script, and the retest leaves the false findings out. Text-only test (reads the files).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { between, section } from '../support/textSlice';

const flow = readFileSync('docs/FLOW.md', 'utf8');
const skillText = readFileSync('.claude/skills/implementar-fila/SKILL.md', 'utf8');

const fixPhase = section(flow, '## Fix phase');
const scriptCheck = (): string =>
  between(fixPhase, '**Script check (stage #4927):**', '**Severity and retest');

describe('SC1 — script check before a second product fix', () => {
  it('"Fix phase" has the script check paragraph before "Severity and retest"', () => {
    expect(fixPhase.indexOf('**Script check (stage #4927):**')).toBeGreaterThan(-1);
    expect(fixPhase.indexOf('**Script check (stage #4927):**')).toBeLessThan(
      fixPhase.indexOf('**Severity and retest'),
    );
  });

  it('defines the repeat finding and marks it for the script check first', () => {
    expect(scriptCheck()).toContain('repeat finding');
    expect(scriptCheck()).toContain('repeat of <k.n> (<earlier fix code>)');
    expect(scriptCheck()).toContain('script check first');
  });

  it('gives the three causes and the Script check line of the PR Summary', () => {
    expect(scriptCheck()).toContain('`produto`');
    expect(scriptCheck()).toContain('`roteiro`');
    expect(scriptCheck()).toContain('`esperado`');
    expect(scriptCheck()).toContain('Script check: <k.n> → <produto|roteiro|esperado>');
    expect(scriptCheck()).toContain('before any product file changes');
    expect(scriptCheck()).toContain('`Achados falsos`');
  });

  it('closes an unreproduced finding as `roteiro` only when the check pins the ❌ on the script', () => {
    expect(scriptCheck()).toContain('does not reproduce');
    expect(scriptCheck()).toContain('pins the ❌ on the script');
    expect(scriptCheck()).toContain('"Defeitos pendentes"');
  });

  it('the Severity paragraph does not send a low closed by the script check to a retest', () => {
    const sev = between(fixPhase, '**Severity and retest', 'On the second failure');
    expect(sev).toContain('the script check above does not close as `roteiro`');
  });

  it('the script check keeps the owner call and the all-esperado round without a retest', () => {
    expect(scriptCheck()).toContain('still goes to that call');
    expect(scriptCheck()).toContain('leads to the closing like an all-low round');
  });

  it('the acceptance criterion names the script check line and "On the second failure" stays last', () => {
    expect(fixPhase).toContain(
      'each repeat or unreproduced finding has its `Script check:` line',
    );
    const last = fixPhase.trimEnd().split('\n').pop()!;
    expect(last).toContain('On the second failure');
  });

  it('"For the tester" leaves the false findings out of the retest and widens the template clause', () => {
    const t = between(flow, 'Retest, after the fix', '## Directed round in groups');
    expect(t).toContain('`Achados falsos`');
    expect(t).toContain('leaves the findings list');
    expect(t).toContain('<and the steps <list> that the fixes affect>');
    expect(t).not.toContain('that the pending-defect fixes affect');
  });

  it('"Retest together" says the steps that the fixes affect and leaves the false findings out', () => {
    const s = section(flow, '## Retest together');
    expect(s).toContain('the steps that the fixes affect');
    expect(s).not.toContain('pending-defect fixes affect');
    expect(s).toContain('`Achados falsos`');
  });

  it('step 4 of the skill marks the repeat findings and keeps the false ones out of the retest', () => {
    const step4 = between(
      skillText,
      '4. **Fix** (rule 2)',
      'What needs an owner decision follows rule 1.',
    );
    expect(step4).toContain('repeat of');
    expect(step4).toContain('script check');
    const retest = between(
      step4,
      '- the fix takes `effort` `medium`',
      '- with `testador=actions`',
    );
    expect(retest).toContain('`Achados falsos`');
  });

  it('the skill stays within the 624 lines that the other text tests allow', () => {
    expect(skillText.split('\n').length).toBeLessThanOrEqual(624);
  });
});
