import { signal } from '@preact/signals';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { CanvasController, type PinPeople } from '../../src/canvas/CanvasController';
import type { CommentPinRenderer } from '../../src/canvas/renderers/commentPins';
import {
  approximateMeasurer,
  createPerson,
  type Person,
  type Thread,
} from '../../src/model';
import { createDisplayImages } from '../../src/store/displayImages';
import { createEditorDerived } from '../../src/store/derived';
import { THREAD_STATE_GLYPHS } from '../../src/utils/threadStateGlyph';
import { textMeasurer } from '../../src/store/textMeasure';
import { startComposing } from '../../src/store/threadUi';
import { setEditing } from '../../src/store/ui';
import { AGENT, HUMAN, T0, T1, message, sampleThread } from '../model/threadFixtures';
import { canvasProject, editorFor, installFakeCanvas, setOnlyScreens } from './harness';

// The conversation pins in CanvasController (CM4, decision 24): hidden by default, in the usual
// frame, recomputing nothing on pan and zoom.
describe('CanvasController: conversation pins', () => {
  const frames: FrameRequestCallback[] = [];
  let rafCalls = 0;
  const flush = () => {
    while (frames.length > 0) for (const frame of frames.splice(0)) frame(0);
  };

  beforeAll(() => {
    installFakeCanvas();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCalls++;
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
  });
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    textMeasurer.value = approximateMeasurer;
    localStorage.clear();
  });

  const OPEN: Thread = sampleThread({
    id: 't1',
    anchor: { kind: 'marking', id: 'M1' },
    messages: [message('a', T0, HUMAN, 'oi'), message('b', T1, AGENT, 'ok')],
  });

  function setup(threads: readonly Thread[] = [OPEN], people: PinPeople | null = null) {
    const base = editorFor(canvasProject());
    const derived = createEditorDerived(base.store, base.ui, undefined, undefined, {
      threads: signal(threads),
      copyId: null,
      identity: signal(null),
    });
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1200 });
    Object.defineProperty(container, 'clientHeight', { value: 900 });
    document.body.append(container);
    const controller = new CanvasController({
      container,
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      ...base,
      derived,
      ...(people ? { people } : {}),
    });
    flush();
    const internals = controller as unknown as {
      pinLayer: CommentPinRenderer;
      frame: { peek(): { pins: readonly unknown[]; draftPin: unknown } };
    };
    return { ...base, derived, controller, internals, container };
  }

  it('they start shown and follow the Comments item of the filter', () => {
    const { controller, ui, internals } = setup();
    flush();
    expect(internals.pinLayer.size).toBe(1);
    ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: false };
    flush();
    expect(internals.pinLayer.size).toBe(0);
    ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
    flush();
    expect(internals.pinLayer.size).toBe(1);
    controller.destroy();
  });

  it('the pin sits at the top right corner of the marking, with the state label', () => {
    const { controller, ui, internals } = setup();
    ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
    flush();
    const node = internals.pinLayer.node('marking:M1');
    // M1 is at (100,100,600,500): the top right corner is (700, 100).
    expect(node?.group.x()).toBeCloseTo(700);
    expect(node?.label.text()).toBe('MA 2');
    // Awaiting human: the last message is from the agent.
    expect(node?.box.fill()).toBe('#ffb020');
    controller.destroy();
  });

  it('the selected conversation shows only its own pin, even with the pins turned off', () => {
    const other = sampleThread({ id: 't2', anchor: { kind: 'marking', id: 'M2' } });
    const { controller, ui, internals } = setup([OPEN, other]);
    ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: false };
    ui.conversation.value = { kind: 'thread', id: 't2' };
    flush();
    expect(internals.pinLayer.size).toBe(1);
    expect(internals.pinLayer.node('marking:M2')).toBeDefined();
    controller.destroy();
  });

  it('they show in View and in Edit, and the canvas filter does not hide them', () => {
    const { controller, ui, internals } = setup();
    ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
    flush();
    setEditing(ui, false);
    flush();
    expect(internals.pinLayer.size).toBe(1);
    setOnlyScreens(ui, true);
    flush();
    expect(internals.pinLayer.size).toBe(1);
    setEditing(ui, true);
    flush();
    expect(internals.pinLayer.size).toBe(1);
    controller.destroy();
  });

  it('the draft at a point shows the dashed pin and nothing besides it', () => {
    const { controller, ui, store, internals } = setup([]);
    const project = store.project.peek()!;
    startComposing(ui, project, { kind: 'point', containerId: 'I1', x: 50, y: 60 });
    flush();
    const node = internals.pinLayer.node('draft');
    expect(node).toBeDefined();
    expect(node?.box.dash()).not.toEqual([]);
    controller.destroy();
  });

  it('pan and zoom do not recompute the groups and do not ask for a second frame', () => {
    const { controller, ui, derived, internals } = setup();
    ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
    flush();
    const groups = derived.threads.pins.value;
    const pins = internals.frame.peek().pins;
    rafCalls = 0;
    controller.zoomBy(2);
    expect(rafCalls).toBe(1);
    flush();
    expect(derived.threads.pins.value).toBe(groups);
    expect(internals.frame.peek().pins).toBe(pins);
    controller.destroy();
  });

  it('turning on the pins asks for a single frame', () => {
    const { controller, ui } = setup();
    rafCalls = 0;
    ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
    expect(rafCalls).toBe(1);
    flush();
    controller.destroy();
  });

  it('each pin has a glyph of the most urgent state, in cv-pin-text; the draft has none', () => {
    const { controller, ui, store, internals } = setup();
    ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
    flush();
    const node = internals.pinLayer.node('marking:M1');
    const glyphs = node?.glyph.getChildren() ?? [];
    // Awaiting human (the last message is from the agent): the person.
    const drawn = glyphs
      .filter((g) => g.visible())
      .map((g) => (g as unknown as { data(): string }).data());
    expect(drawn).toEqual([...THREAD_STATE_GLYPHS.awaitingHuman]);
    expect((glyphs[0] as unknown as { stroke(): string }).stroke()).toBe('#0b1220');
    startComposing(ui, store.project.peek()!, {
      kind: 'point',
      containerId: 'I1',
      x: 50,
      y: 60,
    });
    flush();
    expect(internals.pinLayer.node('draft')?.glyph.visible()).toBe(false);
    controller.destroy();
  });

  it('data-pin-states brings the states in drawing order, one per item of data-pins', () => {
    const agentLast: Thread = sampleThread({
      id: 't2',
      anchor: { kind: 'marking', id: 'M2' },
      messages: [message('c', T0, HUMAN, 'oi')],
    });
    const resolved: Thread = sampleThread({
      id: 't3',
      anchor: { kind: 'container', id: 'I1' },
      resolved: { by: { name: 'Marina Alves', email: 'marina@example.com' }, at: T1 },
      messages: [message('d', T0, HUMAN, 'ok')],
    });
    const { controller, ui, internals, container } = setup([OPEN, agentLast, resolved]);
    ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: false };
    flush();
    expect(container.dataset.pinStates).toBe('');
    ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
    flush();
    const states = (container.dataset.pinStates ?? '').split(',');
    expect(states).toHaveLength(Number(container.dataset.pins));
    expect(states).toContain('awaitingHuman');
    expect(states).toContain('awaitingAgent');
    expect(internals.pinLayer.states).toEqual(states);
    controller.destroy();
  });

  // The opener's face (stage #4146, PE7, decision 18).
  describe('the face of the opener', () => {
    const MARINA: Person = createPerson({
      id: 'p1',
      name: 'Marina Alves',
      email: 'marina@exemplo.com',
      at: T0,
      photo: 'p1.webp',
    });
    const NO_PHOTO: Person = { ...MARINA, photo: null };

    interface Decoded extends ImageBitmap {
      closed: boolean;
    }
    const decoded: Decoded[] = [];
    const decode = vi.fn(async (): Promise<ImageBitmap> => {
      const bitmap = {
        width: 256,
        height: 256,
        closed: false,
        close() {
          this.closed = true;
        },
      } as Decoded;
      decoded.push(bitmap);
      return bitmap;
    });
    const settle = async () => {
      for (let i = 0; i < 4; i++) await Promise.resolve();
      flush();
    };

    function fakePeople(list: readonly Person[]) {
      const people = signal(list);
      const photos = signal<ReadonlyMap<string, Blob>>(
        new Map(list.filter((p) => p.photo).map((p) => [p.id, new Blob([p.id])])),
      );
      // Like the people store: the URL is new when the bytes are.
      const urls = new WeakMap<Blob, string>();
      let made = 0;
      const urlOf = (blob: Blob) => {
        if (!urls.has(blob)) urls.set(blob, `blob:photo-${++made}`);
        return urls.get(blob) ?? null;
      };
      const source: PinPeople = {
        list: people,
        photoUrl: (id) => {
          const blob = photos.value.get(id);
          return blob ? urlOf(blob) : null;
        },
        photoBlob: (id) => photos.value.get(id) ?? null,
      };
      return { source, people, photos };
    }

    beforeEach(() => {
      decoded.length = 0;
      decode.mockClear();
      vi.stubGlobal('createImageBitmap', decode);
    });

    it('a pin whose opener has a photo draws it, with the count; the state color stays', async () => {
      const { source } = fakePeople([MARINA]);
      const { controller, ui, internals, container } = setup([OPEN], source);
      ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
      flush();
      await settle();
      const node = internals.pinLayer.node('marking:M1');
      expect(node?.face.visible()).toBe(true);
      expect(node?.face.image()).toBe(decoded[0]);
      expect(node?.label.text()).toBe('2');
      expect(node?.box.fill()).toBe('#ffb020');
      expect(container.dataset.pinFaces).toBe('1');
      expect(container.dataset.pinStates).toBe('awaitingHuman');
      controller.destroy();
    });

    it('without a photo, or without a profile, the initials stay and data-pin-faces is 0', async () => {
      const { source } = fakePeople([NO_PHOTO]);
      const { controller, ui, internals, container } = setup([OPEN], source);
      ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
      flush();
      await settle();
      const node = internals.pinLayer.node('marking:M1');
      expect(node?.face.visible()).toBe(false);
      expect(node?.label.text()).toBe('MA 2');
      expect(container.dataset.pinFaces).toBe('0');
      controller.destroy();
      const bare = setup([OPEN]);
      bare.ui.canvasFilter.value = { ...bare.ui.canvasFilter.value, comments: true };
      flush();
      expect(bare.container.dataset.pinFaces).toBe('0');
      bare.controller.destroy();
    });

    it('a group of several conversations keeps the count and no face', async () => {
      const second = sampleThread({
        id: 't2',
        anchor: { kind: 'marking', id: 'M1' },
        messages: [message('c', T0, HUMAN, 'oi')],
      });
      const { source } = fakePeople([MARINA]);
      const { controller, ui, internals, container } = setup([OPEN, second], source);
      ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
      flush();
      await settle();
      const node = internals.pinLayer.node('marking:M1');
      expect(node?.face.visible()).toBe(false);
      expect(node?.label.text()).toBe('2');
      expect(container.dataset.pinFaces).toBe('0');
      controller.destroy();
    });

    it('decodes once per photo: pan and zoom do not decode, a new photo closes the older bitmap', async () => {
      const { source, photos } = fakePeople([MARINA]);
      const { controller, ui, internals } = setup([OPEN], source);
      ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
      flush();
      await settle();
      expect(decode).toHaveBeenCalledTimes(1);
      controller.zoomBy(2);
      flush();
      controller.zoomBy(0.5);
      flush();
      expect(decode).toHaveBeenCalledTimes(1);
      photos.value = new Map([['p1', new Blob(['changed'])]]);
      await settle();
      expect(decode).toHaveBeenCalledTimes(2);
      // Closed only after the pin handed the new bitmap to its node (a draw never sees a closed one).
      const node = internals.pinLayer.node('marking:M1');
      expect(node?.face.image()).toBe(decoded[1]);
      expect(decoded[0]?.closed).toBe(true);
      expect(decoded[1]?.closed).toBe(false);
      controller.destroy();
      expect(decoded[1]?.closed).toBe(true);
    });

    it('a photo that arrives later widens the pin in one more frame', async () => {
      const { source, people, photos } = fakePeople([NO_PHOTO]);
      const { controller, ui, internals, container } = setup([OPEN], source);
      ui.canvasFilter.value = { ...ui.canvasFilter.value, comments: true };
      flush();
      expect(internals.pinLayer.node('marking:M1')?.face.visible()).toBe(false);
      photos.value = new Map([['p1', new Blob(['p1'])]]);
      people.value = [MARINA];
      await settle();
      expect(internals.pinLayer.node('marking:M1')?.face.visible()).toBe(true);
      expect(container.dataset.pinFaces).toBe('1');
      controller.destroy();
    });
  });
});
