import { cleanup, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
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
import { r, raw, structureProject } from '../../support/structureFixtures';
import { showReviewPanel } from './reviewHarness';

// The Before/After preview of an item in the review Details (stage #3206, RV6, decision 10): two
// thumbnails that share one frame for a marking drawn as a component, one crop with both rectangles
// for one without, the existing ImageCompare for a replaced container file, nothing for an arrow.

interface StubProps {
  readonly project: Project;
  readonly itemId: string;
  readonly frame?: Rect;
  readonly outlines?: readonly { rect: Rect; kind: 'in' | 'out' }[];
  readonly interactive?: boolean;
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

/** The side control of the mini canvas: its button named `name`. */
const sideButton = (name: string) =>
  screen.getByRole('button', { name }) as HTMLButtonElement;

const markingRect = (p: Project, id: string) => p.markings.find((m) => m.id === id)?.rect;

describe('review preview, one side at a time (D6)', () => {
  it('draws After only, with no outline, interactive, and the framed rectangles of both sides', async () => {
    const before = base();
    await show(before, setMarkingRect(before, 'B', NEW), 'B');
    expect(document.querySelectorAll('.preview-host-stub')).toHaveLength(1);
    const host = hostOf('After: Button');
    expect(host.outlines ?? []).toEqual([]);
    expect(host.interactive).toBe(true);
    expect(host.itemId).toBe('B');
    expect(markingRect(host.project, 'B')).toEqual(NEW);
    // The frame still holds both rectangles, so switching sides keeps the scale.
    expect(contains(host.frame as Rect, OLD)).toBe(true);
    expect(contains(host.frame as Rect, NEW)).toBe(true);
    expect(sideButton('After').getAttribute('aria-pressed')).toBe('true');
    expect(sideButton('Before').getAttribute('aria-pressed')).toBe('false');
  });

  it('Before shows the committed project on the same frame', async () => {
    const before = base();
    await show(before, setMarkingRect(before, 'B', NEW), 'B');
    await userEvent.click(sideButton('Before'));
    const host = hostOf('Before: Button');
    expect(markingRect(host.project, 'B')).toEqual(OLD);
    expect(host.outlines ?? []).toEqual([]);
    // Both sides come from one plan: the frame is the same object on both.
    await userEvent.click(sideButton('After'));
    expect(hostOf('After: Button').frame).toBe(host.frame);
    expect(document.querySelectorAll('.preview-host-stub')).toHaveLength(1);
  });

  it('a marking with no component drawing gets the same control, no dashed or solid overlay', async () => {
    const before = base();
    const moved = r(650, 120, 100, 100);
    await show(before, setMarkingRect(before, 'P', moved), 'P');
    expect(hostOf('After: Plain').outlines ?? []).toEqual([]);
    expect(markingRect(hostOf('After: Plain').project, 'P')).toEqual(moved);
    await userEvent.click(sideButton('Before'));
    expect(markingRect(hostOf('Before: Plain').project, 'P')).toEqual(
      r(600, 100, 100, 100),
    );
  });

  it('a created marking disables Before and shows After', async () => {
    const before = base();
    const made = createMarking(before, {
      id: 'N',
      containerId: 'I1',
      rect: r(400, 400, 100, 40),
      name: 'Fresh',
    });
    await show(before, made, 'N');
    expect(sideButton('Before').disabled).toBe(true);
    expect(sideButton('After').disabled).toBe(false);
    expect(hostOf('After: Fresh').outlines ?? []).toEqual([]);
  });

  it('a removed marking disables After and starts on Before', async () => {
    const before = base();
    await show(before, removeMarking(before, 'P'), 'P');
    expect(sideButton('After').disabled).toBe(true);
    expect(sideButton('Before').getAttribute('aria-pressed')).toBe('true');
    expect(hostOf('Before: Plain').itemId).toBe('P');
  });

  it('a marking that changes group is one side at a time too', async () => {
    const before = base();
    const moved = r(1200, 100, 100, 100);
    await show(before, setMarkingSpace(before, 'P', null, moved), 'P');
    const fresh = hostOf('After: Plain');
    expect(markingRect(fresh.project, 'P')).toEqual(moved);
    await userEvent.click(sideButton('Before'));
    const old = hostOf('Before: Plain');
    expect(markingRect(old.project, 'P')).toEqual(r(600, 100, 100, 100));
    expect(old.frame).toEqual(fresh.frame);
    expect(document.querySelectorAll('.preview-host-stub')).toHaveLength(1);
  });

  it('has no "open on canvas" button', async () => {
    const before = base();
    await show(before, setMarkingRect(before, 'B', NEW), 'B');
    expect(screen.queryByRole('button', { name: /canvas/i })).toBeNull();
  });

  it('is in Portuguese in pt-BR', async () => {
    locale.value = 'pt-BR';
    const before = base();
    await show(before, setMarkingRect(before, 'B', NEW), 'B');
    expect(screen.getByRole('img', { name: 'Depois: Button' })).toBeTruthy();
    expect(sideButton('Antes')).toBeTruthy();
    expect(sideButton('Depois').getAttribute('aria-pressed')).toBe('true');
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
