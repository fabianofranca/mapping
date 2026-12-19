import { describe, expect, it, vi } from 'vitest';
import { arrivalMarks } from '../../src/canvas/arrivals';
import { canvasNotices } from '../../src/canvas/notices';
import { t } from '../../src/i18n';
import type { Arrival, Project } from '../../src/model';
import { PERSPECTIVE_PATHS } from '../../src/utils/perspectiveGlyph';
import { canvasProject } from './harness';

// The generic canvas notice (stage #5127, LM7, decision 35): the arrival is its only kind.

const mark = (p: Project, root: string, fromName = 'Data'): Project => ({
  ...p,
  arrivals: [...p.arrivals, { root, from: 'V', fromName } satisfies Arrival],
});

describe('canvasNotices', () => {
  it('none without an arrival', () => {
    expect(canvasNotices(arrivalMarks(canvasProject()))).toEqual([]);
    expect(canvasNotices(null)).toEqual([]);
  });

  it('one arrival gives one arrival notice with the target, label, message and glyph', () => {
    const [n, ...rest] = canvasNotices(arrivalMarks(mark(canvasProject(), 'I2')));
    expect(rest).toEqual([]);
    expect(n).toMatchObject({
      kind: 'arrival',
      targetId: 'I2',
      glyph: PERSPECTIVE_PATHS,
      label: t('perspective.canvas.cameFrom', { name: 'Data' }),
      message: t('perspective.notice.arrival', { name: 'Data' }),
    });
    expect(n?.message).toContain('Data');
  });

  it('dismiss removes the arrival through the perspective actions', () => {
    const [n] = canvasNotices(arrivalMarks(mark(canvasProject(), 'I2')));
    const dismissArrival = vi.fn(() => ({ ok: true as const, value: undefined }));
    n?.dismiss({ dismissArrival });
    expect(dismissArrival).toHaveBeenCalledWith('I2');
  });

  it('is memoized by the marks', () => {
    const marks = arrivalMarks(mark(canvasProject(), 'I2'));
    expect(canvasNotices(marks)).toBe(canvasNotices(marks));
  });
});
