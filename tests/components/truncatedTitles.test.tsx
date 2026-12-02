import { cleanup } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { Breadcrumbs } from '../../src/ui/Breadcrumbs';
import { sampleProject } from '../model/fixtures';
import { createHarness, renderLive } from './harness';

// Text that is cut with an ellipsis in the narrow window carries the whole text in `title`
// (report of the guided round of the Parent marking stage, finding 1).

afterEach(cleanup);

describe('truncated text with a hint', () => {
  it('each level of the path has the whole name in title', () => {
    const harness = createHarness(sampleProject());
    harness.ui.selection.value = { kind: 'marking', id: 'M2' };
    renderLive(harness, () => <Breadcrumbs onSelect={() => undefined} />);
    const names = document.querySelectorAll('.crumb-name');
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name.getAttribute('title')).toBe(name.textContent);
  });
});
