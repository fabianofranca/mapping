import { cleanup, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createArrow,
  createMarking,
  removeMarking,
  replaceContainer,
  setMarkingRect,
  setMarkingSpace,
  type Project,
  type Rect,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { SPEC_FILE, SPEC_JSON, packageTexts } from '../../model/componentFixtures';
import { propose } from '../../model/proposalFixtures';
import { sampleProject } from '../../model/fixtures';
import { materialize, r, raw, structureProject } from '../../support/structureFixtures';
import { showReviewPanel } from './reviewHarness';

// The Before/After preview of an item in the review Details (stage #3206, RV6, decision 10): two
// thumbnails that share one frame for a marking drawn as a component, one crop with both rectangles
// for one without, the existing ImageCompare for a replaced container file, nothing for an arrow.

interface StubProps {
  readonly project: Project;
  readonly itemId: string;
  readonly frame?: Rect;
  readonly outlines?: readonly { rect: Rect; kind: 'in' | 'out' }[];
}
const hosts = vi.hoisted(() => ({ calls: [] as unknown[] }));
vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: (props: unknown) => {
    hosts.calls.push(props);
    return <div class="preview-host-stub" />;
  },
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
  hosts.calls.length = 0;
});
afterEach(cleanup);

/** The props the thumbnail named `name` handed to its host (the last render). */
function hostOf(name: string): StubProps {
  const thumb = screen.getByRole('img', { name });
  const index = [...document.querySelectorAll('.preview-host-stub')].indexOf(
    thumb.querySelector('.preview-host-stub') as Element,
  );
  const props = hosts.calls.slice(
    -document.querySelectorAll('.preview-host-stub').length,
  )[index];
  return props as StubProps;
}

const contains = (frame: Rect, inner: Rect): boolean =>
  frame.x <= inner.x &&
  frame.y <= inner.y &&
  frame.x + frame.width >= inner.x + inner.width &&
  frame.y + frame.height >= inner.y + inner.height;

const OLD = r(100, 100, 200, 80);
const NEW = r(100, 100, 320, 140);

/** Markings B (a component, "Button") and P (plain, "Plain") in I1 (1000×800 at the origin). */
function base(): Project {
  const p = structureProject(
    [
      raw('B', OLD, { name: 'Button' }),
      raw('P', r(600, 100, 100, 100), { name: 'Plain' }),
      raw('K', r(10, 10, 5, 5), { name: 'Keep' }),
    ],
    ['B'],
  );
  return p;
}

const show = (before: Project, after: Project, id: string) =>
  showReviewPanel(
    {
      project: before,
      proposals: [propose(before, after)],
      files: {
        [SPEC_FILE]: JSON.stringify(SPEC_JSON),
        ...Object.fromEntries(packageTexts()),
      },
    },
    { level: 'item', id },
    { form: false },
  );

describe('review preview, marking drawn as a component', () => {
  it('a resized button gets two thumbnails that share one frame around both rectangles', async () => {
    const before = base();
    await show(before, setMarkingRect(before, 'B', NEW), 'B');
    const beforeHost = hostOf('Before: Button');
    const afterHost = hostOf('After: Button');
    expect(beforeHost.frame).toBeDefined();
    expect(afterHost.frame).toBe(beforeHost.frame);
    expect(contains(beforeHost.frame as Rect, OLD)).toBe(true);
    expect(contains(beforeHost.frame as Rect, NEW)).toBe(true);
    // The margin: the frame is larger than the union of the two rectangles.
    expect((beforeHost.frame as Rect).width).toBeGreaterThan(320);
    expect(beforeHost.itemId).toBe('B');
    expect(afterHost.itemId).toBe('B');
  });

  it('outlines the old rectangle dashed out on Before and the new one solid in on After', async () => {
    const before = base();
    await show(before, setMarkingRect(before, 'B', NEW), 'B');
    expect(hostOf('Before: Button').outlines).toEqual([{ rect: OLD, kind: 'out' }]);
    expect(hostOf('After: Button').outlines).toEqual([{ rect: NEW, kind: 'in' }]);
  });

  it('the two thumbnails show the committed project and the preview', async () => {
    const before = base();
    await show(before, setMarkingRect(before, 'B', NEW), 'B');
    const markingRect = (p: Project) => p.markings.find((m) => m.id === 'B')?.rect;
    expect(markingRect(hostOf('Before: Button').project)).toEqual(OLD);
    expect(markingRect(hostOf('After: Button').project)).toEqual(NEW);
  });

  it('a created component marking gets only After', async () => {
    const before = base();
    const after = materialize(
      createMarking(before, {
        id: 'N',
        containerId: 'I1',
        rect: r(400, 400, 100, 40),
        name: 'Fresh',
      }),
      'N',
    );
    await show(before, after, 'N');
    expect(screen.queryByRole('img', { name: /^Before:/ })).toBeNull();
    expect(hostOf('After: Fresh').outlines).toEqual([
      { rect: r(400, 400, 100, 40), kind: 'in' },
    ]);
  });

  it('a removed component marking gets only Before', async () => {
    const before = base();
    await show(before, removeMarking(before, 'B'), 'B');
    expect(screen.queryByRole('img', { name: /^After:/ })).toBeNull();
    expect(hostOf('Before: Button').outlines).toEqual([{ rect: OLD, kind: 'out' }]);
  });

  it('is in Portuguese in pt-BR', async () => {
    locale.value = 'pt-BR';
    const before = base();
    await show(before, setMarkingRect(before, 'B', NEW), 'B');
    expect(screen.getByRole('img', { name: 'Antes: Button' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Depois: Button' })).toBeTruthy();
  });
});

describe('review preview, marking without a component drawing', () => {
  it('gets one crop with both rectangles, the old one dashed out and the new one solid in', async () => {
    const before = base();
    const moved = r(650, 120, 100, 100);
    await show(before, setMarkingRect(before, 'P', moved), 'P');
    expect(screen.queryByRole('img', { name: /^Before:/ })).toBeNull();
    expect(screen.queryByRole('img', { name: /^After:/ })).toBeNull();
    const crop = hostOf('Before and after: Plain');
    expect(crop.outlines).toEqual([
      { rect: r(600, 100, 100, 100), kind: 'out' },
      { rect: moved, kind: 'in' },
    ]);
    expect(contains(crop.frame as Rect, r(600, 100, 100, 100))).toBe(true);
    expect(contains(crop.frame as Rect, moved)).toBe(true);
    expect(document.querySelectorAll('.preview-host-stub')).toHaveLength(1);
  });

  it('a created one is only the solid in rectangle, a removed one only the dashed out one', async () => {
    const before = base();
    const made = createMarking(before, {
      id: 'N',
      containerId: 'I1',
      rect: r(400, 400, 100, 40),
      name: 'Fresh',
    });
    await show(before, made, 'N');
    expect(hostOf('Before and after: Fresh').outlines).toEqual([
      { rect: r(400, 400, 100, 40), kind: 'in' },
    ]);
    cleanup();
    hosts.calls.length = 0;
    await show(before, removeMarking(before, 'P'), 'P');
    expect(hostOf('Before and after: Plain').outlines).toEqual([
      { rect: r(600, 100, 100, 100), kind: 'out' },
    ]);
  });
});

describe('review preview, marking that changes group', () => {
  it('a plain marking moved from a container to the canvas gets Before and After, not one crop', async () => {
    const before = base();
    const moved = r(1200, 100, 100, 100);
    await show(before, setMarkingSpace(before, 'P', null, moved), 'P');
    expect(screen.queryByRole('img', { name: /^Before and after:/ })).toBeNull();
    const old = hostOf('Before: Plain');
    const fresh = hostOf('After: Plain');
    expect(old.outlines).toEqual([{ rect: r(600, 100, 100, 100), kind: 'out' }]);
    expect(fresh.outlines).toEqual([{ rect: moved, kind: 'in' }]);
    expect(fresh.frame).toBe(old.frame);
  });
});

describe('review preview, containers and arrows', () => {
  it('a container with a replaced file gets the ImageCompare', async () => {
    const before = sampleProject();
    const after = replaceContainer(before, 'I2', {
      file: 'images/front-2.jpg',
      width: 2000,
      height: 2000,
    });
    await showReviewPanel(
      { project: before, proposals: [propose(before, after)] },
      { level: 'image', id: 'I2' },
      { form: false },
    );
    // The preview comes after the fields, outside the summary (header and decision card).
    expect(document.querySelector('.review-summary .image-compare')).toBeNull();
    expect(document.querySelector('.image-compare')).not.toBeNull();
    expect(screen.getByRole('slider')).toBeTruthy();
    expect(document.querySelectorAll('.preview-host-stub')).toHaveLength(0);
  });

  it('a container whose file does not change gets no preview', async () => {
    const before = sampleProject();
    const after = {
      ...before,
      containers: before.containers.map((c) =>
        c.id === 'I2' ? { ...c, name: 'Other' } : c,
      ),
    };
    await showReviewPanel(
      { project: before, proposals: [propose(before, after as Project)] },
      { level: 'image', id: 'I2' },
      { form: false },
    );
    const summary = document.querySelector('.review-summary') as HTMLElement;
    expect(summary.querySelector('.review-preview')).toBeNull();
  });

  it('an arrow gets no preview', async () => {
    const before = base();
    const after = createArrow(before, { id: 'AR1', from: 'B', to: 'P' });
    await showReviewPanel(
      { project: before, proposals: [propose(before, after)] },
      { level: 'item', id: 'AR1' },
      { form: false },
    );
    expect(document.querySelector('.review-preview')).toBeNull();
  });
});
