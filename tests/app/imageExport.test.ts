import { withoutNames } from '../../src/utils/problemText';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  exportContainerImage,
  exportMarkingIds,
  exportMarkingsImage,
} from '../../src/app/imageExport';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import { selectItems } from '../../src/store/ui';
import { clearReportedErrors, reportedErrors, reportError } from '../../src/utils/report';
import { addBackgroundContainer, createMirror } from '../../src/model';
import { VIEW_DRAWING_START } from '../../src/store/viewDrawingMode';
import { createHarness } from '../components/harness';
import { sampleProject } from '../model/fixtures';
import { r, raw, structureProject } from '../support/structureFixtures';
import { DARK, LIGHT, viewProject } from '../support/viewDrawingFixtures';

const share = vi.hoisted(() => ({
  canSaveWithPicker: vi.fn(() => true),
  saveBlobWithPicker: vi.fn(),
  downloadFile: vi.fn(),
}));
vi.mock('../../src/storage/share', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/storage/share')>()),
  ...share,
}));
const drawn = vi.hoisted(() => ({ renderDrawnExport: vi.fn() }));
vi.mock('../../src/canvas/components/drawnExport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/canvas/components/drawnExport')>()),
  ...drawn,
}));
const crop = vi.hoisted(() => ({ cropToPng: vi.fn() }));
vi.mock('../../src/storage/imageCrop', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/storage/imageCrop')>()),
  ...crop,
}));

// pt-BR kept: shared fixture data asserted by tests/model (sampleProject: 'images/lateral.jpg')

const source = new Blob(['source'], { type: 'image/jpeg' });
const png = new Blob(['png'], { type: 'image/png' });

function setup() {
  const harness = createHarness(sampleProject());
  const readImage = vi
    .spyOn(harness.context.session, 'readImage')
    .mockResolvedValue(source);
  return { harness, readImage };
}

beforeEach(() => {
  locale.value = 'en-US';
  share.canSaveWithPicker.mockReturnValue(true);
  share.saveBlobWithPicker.mockImplementation(
    async (_name: string, _mime: string, data: Promise<Blob>) => {
      await data;
      return 'saved';
    },
  );
  crop.cropToPng.mockResolvedValue(png);
  drawn.renderDrawnExport.mockResolvedValue({ blob: png, leftOut: false });
});
afterEach(() => {
  vi.clearAllMocks();
});

describe('exportMarkingIds', () => {
  it('uses the whole selection of markings when the target is in it', () => {
    const { harness } = setup();
    selectItems(harness.ui, [
      { kind: 'marking', id: 'M1' },
      { kind: 'image', id: 'I1' },
      { kind: 'marking', id: 'M2' },
    ]);
    expect(exportMarkingIds(harness.context, 'M2')).toEqual(['M1', 'M2']);
  });

  it('uses the target alone when it is outside the selection', () => {
    const { harness } = setup();
    selectItems(harness.ui, [{ kind: 'marking', id: 'M1' }]);
    expect(exportMarkingIds(harness.context, 'M3')).toEqual(['M3']);
  });
});

describe('exportContainerImage: mirrors (stage #5513)', () => {
  it("composes a mirror from its original's file", async () => {
    const harness = createHarness(createMirror(sampleProject(), 'I1', { id: 'MR' }));
    const readImage = vi
      .spyOn(harness.context.session, 'readImage')
      .mockResolvedValue(source);
    await exportContainerImage(harness.context, 'MR');
    expect(readImage).toHaveBeenCalledWith('images/lateral.jpg');
    expect(crop.cropToPng).not.toHaveBeenCalled();
    expect(drawn.renderDrawnExport).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceId: 'MR',
        mirrorOf: 'I1',
        background: { kind: 'file', data: source },
      }),
    );
  });

  it("names an unnamed mirror's file after its original", async () => {
    const harness = createHarness(createMirror(sampleProject(), 'I1', { id: 'MR' }));
    vi.spyOn(harness.context.session, 'readImage').mockResolvedValue(source);
    await exportContainerImage(harness.context, 'MR');
    expect(share.saveBlobWithPicker.mock.calls[0]?.[0]).toBe('lateral.png');
  });
});

describe('exportMarkingsImage', () => {
  it('opens "Save as" before any await, with the marking name and the full-size crop', async () => {
    const { harness, readImage } = setup();
    const done = exportMarkingsImage(harness.context, ['M2']);
    // Synchronous: the picker needs the user gesture.
    expect(share.saveBlobWithPicker).toHaveBeenCalledTimes(1);
    expect(share.saveBlobWithPicker.mock.calls[0]?.slice(0, 2)).toEqual([
      'lateral-m2.png',
      'image/png',
    ]);
    await done;
    expect(readImage).toHaveBeenCalledWith('images/lateral.jpg');
    expect(crop.cropToPng).toHaveBeenCalledWith(
      source,
      { x: 1200, y: 1200, width: 400, height: 200 },
      null,
    );
    expect(harness.ui.toast.value).toBe(t('export.image.done'));
    expect(share.downloadFile).not.toHaveBeenCalled();
  });

  it('names a selection with the word and the count and crops the bounding box', async () => {
    const { harness } = setup();
    await exportMarkingsImage(harness.context, ['M2', 'M3']);
    expect(share.saveBlobWithPicker.mock.calls[0]?.[0]).toBe(
      `lateral-${t('export.image.selectionWord')}-2.png`,
    );
    expect(crop.cropToPng.mock.calls[0]?.[1]).toEqual({
      x: 1200,
      y: 1200,
      width: 400,
      height: 200,
    });
  });

  it('a cancelled picker shows no toast', async () => {
    const { harness } = setup();
    share.saveBlobWithPicker.mockResolvedValue('cancelled');
    await exportMarkingsImage(harness.context, ['M2']);
    expect(harness.ui.toast.value).toBeNull();
  });

  it('a failed save shows the failure toast', async () => {
    const { harness } = setup();
    share.saveBlobWithPicker.mockResolvedValue('failed');
    await exportMarkingsImage(harness.context, ['M2']);
    expect(harness.ui.toast.value).toBe(t('export.image.failed'));
  });

  it('without the picker, downloads a file with the same name', async () => {
    const { harness } = setup();
    share.canSaveWithPicker.mockReturnValue(false);
    await exportMarkingsImage(harness.context, ['M2']);
    expect(share.saveBlobWithPicker).not.toHaveBeenCalled();
    expect(share.downloadFile).toHaveBeenCalledTimes(1);
    const file = share.downloadFile.mock.calls[0]?.[0] as File;
    expect(file.name).toBe('lateral-m2.png');
    expect(file.type).toBe('image/png');
    expect(harness.ui.toast.value).toBe(t('export.image.downloaded'));
  });

  it('a failed crop gives one Diagnostics entry on the download path', async () => {
    const { harness } = setup();
    share.canSaveWithPicker.mockReturnValue(false);
    crop.cropToPng.mockRejectedValue(new Error('crop'));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    clearReportedErrors();
    await exportMarkingsImage(harness.context, ['M2']);
    expect(reportedErrors.value.map((e) => e.context)).toEqual(['export.image']);
    expect(harness.ui.toast.value).toBe(t('export.image.failed'));
    errorLog.mockRestore();
  });

  it('a failed crop gives one Diagnostics entry on the picker path', async () => {
    const { harness } = setup();
    crop.cropToPng.mockRejectedValue(new Error('crop'));
    // Like the real picker: it reports the rejected data once, as `export.saveWrite`.
    share.saveBlobWithPicker.mockImplementation(
      async (_n: string, _m: string, data: Promise<Blob>) => {
        try {
          await data;
          return 'saved';
        } catch (e) {
          reportError('export.saveWrite', e);
          return 'failed';
        }
      },
    );
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    clearReportedErrors();
    await exportMarkingsImage(harness.context, ['M2']);
    expect(reportedErrors.value.map((e) => e.context)).toEqual(['export.saveWrite']);
    expect(harness.ui.toast.value).toBe(t('export.image.failed'));
    errorLog.mockRestore();
  });

  it('a missing image file fails, with the error in Diagnostics', async () => {
    const { harness, readImage } = setup();
    share.canSaveWithPicker.mockReturnValue(false);
    readImage.mockResolvedValue(null);
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await exportMarkingsImage(harness.context, ['M2']);
    expect(share.downloadFile).not.toHaveBeenCalled();
    expect(harness.ui.toast.value).toBe(t('export.image.failed'));
    expect(reportedErrors.value.some((e) => e.context === 'export.image')).toBe(true);
    errorLog.mockRestore();
  });

  it('CL1.25: a file name with a comma or a colon leaves no part of it in the copied text', async () => {
    const { harness } = setup();
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    share.canSaveWithPicker.mockReturnValue(false);
    harness.context.session.store.apply((p) => ({
      ...p,
      containers: p.containers.map((c) =>
        c.file === null ? c : { ...c, file: 'Login, Acme: Quokka.png' },
      ),
    }));
    clearReportedErrors();
    vi.mocked(harness.context.session.readImage).mockResolvedValue(null);
    await exportMarkingsImage(harness.context, ['M2']);
    const copied = withoutNames(reportedErrors.value[0]?.message ?? '');
    expect(copied).toBe('image file missing: "<text>"');
    errorLog.mockRestore();
  });

  it('does nothing for markings that cannot be exported (different images)', async () => {
    const { harness } = setup();
    await exportMarkingsImage(harness.context, ['M1', 'M4']);
    expect(share.saveBlobWithPicker).not.toHaveBeenCalled();
    expect(share.downloadFile).not.toHaveBeenCalled();
  });

  it('exports with a locked marking (export is a read)', async () => {
    const { harness } = setup();
    harness.actions.setMarkingLocked('M2', true);
    await exportMarkingsImage(harness.context, ['M2']);
    expect(crop.cropToPng).toHaveBeenCalledTimes(1);
  });
});

// Stage #4056, DI3: the drawn path (decisions 5 to 12).
describe('the drawn export', () => {
  /** A container without a file ("Fundo", 400×300, white) with a component `C1` inside, and one on the canvas. */
  function withComponents() {
    const p = structureProject(
      [
        raw('C1', r(10, 20, 100, 50), { container: 'B1' }),
        raw('CV', r(3000, 3000, 80, 40), { container: null }),
        raw('P1', r(200, 100, 50, 50), { container: 'B1' }),
      ],
      ['C1', 'CV'],
    );
    return addBackgroundContainer(p, {
      id: 'B1',
      name: 'Fundo',
      width: 400,
      height: 300,
      background: '#FFFFFF',
      center: { x: 8000, y: 8000 },
    });
  }

  it('a container without a file draws: color and drawings, named after the container', async () => {
    const harness = createHarness(withComponents());
    await exportContainerImage(harness.context, 'B1');
    expect(share.saveBlobWithPicker.mock.calls[0]?.[0]).toBe('Fundo.png');
    expect(crop.cropToPng).not.toHaveBeenCalled();
    const request = drawn.renderDrawnExport.mock.calls[0]?.[0];
    expect(request.region).toEqual({ x: 0, y: 0, width: 400, height: 300 });
    expect(request.background).toEqual({ kind: 'color', color: expect.any(String) });
    expect(request.spaceId).toBe('B1');
    expect(harness.ui.toast.value).toBe(t('export.image.done'));
  });

  it('a container with a file and a component inside the region draws over the file', async () => {
    const { harness, readImage } = setup();
    // The sample project has no component catalog: hand the export the drawing of a component over the file.
    vi.spyOn(harness.context.derived, 'viewDrawingsOf').mockReturnValue(
      new Map([['M2', { markingId: 'M2', containerId: 'I1' }]]) as never,
    );
    await exportContainerImage(harness.context, 'I1');
    expect(readImage).toHaveBeenCalledWith('images/lateral.jpg');
    expect(crop.cropToPng).not.toHaveBeenCalled();
    const request = drawn.renderDrawnExport.mock.calls[0]?.[0];
    expect(request.background).toEqual({ kind: 'file', data: source });
  });

  it('a region over a file with no drawing keeps the byte-for-byte crop', async () => {
    const { harness } = setup();
    await exportMarkingsImage(harness.context, ['M2']);
    expect(drawn.renderDrawnExport).not.toHaveBeenCalled();
    expect(crop.cropToPng).toHaveBeenCalledWith(
      source,
      { x: 1200, y: 1200, width: 400, height: 200 },
      null,
    );
  });

  it('a canvas component draws with no background, named after the page', async () => {
    const harness = createHarness(withComponents());
    await exportMarkingsImage(harness.context, ['CV']);
    const request = drawn.renderDrawnExport.mock.calls[0]?.[0];
    expect(request.background).toBeNull();
    expect(request.spaceId).toBeNull();
    expect(request.region).toEqual({ x: 3000, y: 3000, width: 80, height: 40 });
    expect(share.saveBlobWithPicker.mock.calls[0]?.[0]).toBe('Page-1-cv.png');
  });

  it('a floating drawing over the region does not stop the byte-for-byte crop', async () => {
    const base = sampleProject();
    const harness = createHarness({
      ...base,
      markings: base.markings.map((m) => (m.id === 'M2' ? { ...m, floating: true } : m)),
    });
    vi.spyOn(harness.context.session, 'readImage').mockResolvedValue(source);
    vi.spyOn(harness.context.derived, 'viewDrawingsOf').mockReturnValue(
      new Map([['M2', { markingId: 'M2', containerId: 'I1' }]]) as never,
    );
    await exportContainerImage(harness.context, 'I1');
    expect(drawn.renderDrawnExport).not.toHaveBeenCalled();
    expect(crop.cropToPng).toHaveBeenCalled();
  });

  it('a canvas export draws only the components of the exported page', async () => {
    const base = withComponents();
    const project = {
      ...base,
      markings: [
        ...base.markings,
        raw('CV2', r(3010, 3010, 80, 40), { container: null, pageId: 'PG2' }),
      ],
    };
    const harness = createHarness(project);
    const drawing = (markingId: string) => ({ markingId, containerId: null });
    vi.spyOn(harness.context.derived, 'viewDrawingsOf').mockReturnValue(
      new Map([
        ['CV', drawing('CV')],
        ['CV2', drawing('CV2')],
      ]) as never,
    );
    await exportMarkingsImage(harness.context, ['CV']);
    const request = drawn.renderDrawnExport.mock.calls[0]?.[0];
    expect([...request.drawings.keys()]).toEqual(['CV']);
  });

  // Stage #4347, VM1 (decision 9): the export draws what the person's view shows on the canvas.
  describe('with the person’s view of the drawing mode', () => {
    function themedBoard() {
      return addBackgroundContainer(viewProject(), {
        id: 'B1',
        name: 'Board',
        width: 400,
        height: 300,
        background: { $token: 'bg' },
        center: { x: 8000, y: 8000 },
      });
    }

    it('paints the container background in the entry the view picked', async () => {
      const harness = createHarness(themedBoard());
      await exportContainerImage(harness.context, 'B1');
      expect(drawn.renderDrawnExport.mock.calls[0]?.[0].background).toEqual({
        kind: 'color',
        color: LIGHT.toUpperCase(),
      });
      drawn.renderDrawnExport.mockClear();
      harness.ui.viewDrawingMode.value = {
        ...VIEW_DRAWING_START,
        mode: { theme: 'dark' },
        lastAxis: 'theme',
      };
      await exportContainerImage(harness.context, 'B1');
      expect(drawn.renderDrawnExport.mock.calls[0]?.[0].background).toEqual({
        kind: 'color',
        color: DARK.toUpperCase(),
      });
    });

    it('reads the drawings through the view, not the project mode', async () => {
      const harness = createHarness(themedBoard());
      const viewDrawings = vi
        .spyOn(harness.context.derived, 'viewDrawingsOf')
        .mockReturnValue(
          new Map([['M9', { markingId: 'M9', containerId: 'B1' }]]) as never,
        );
      const projectMode = vi.spyOn(harness.context.derived, 'drawingsOf');
      await exportContainerImage(harness.context, 'B1');
      expect(viewDrawings).toHaveBeenCalled();
      expect(projectMode).not.toHaveBeenCalled();
      const request = drawn.renderDrawnExport.mock.calls[0]?.[0];
      expect([...request.drawings.keys()]).toEqual(['M9']);
    });
  });

  it('adds the remote-images sentence to the outcome toast', async () => {
    const harness = createHarness(withComponents());
    drawn.renderDrawnExport.mockResolvedValue({ blob: png, leftOut: true });
    await exportContainerImage(harness.context, 'B1');
    expect(harness.ui.toast.value).toBe(
      `${t('export.image.done')} ${t('export.image.remoteLeftOut')}`,
    );
  });

  it('a failed drawing gives one Diagnostics entry on each path', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // Download path: the export reports.
    share.canSaveWithPicker.mockReturnValue(false);
    drawn.renderDrawnExport.mockRejectedValue(new Error('draw'));
    const harness = createHarness(withComponents());
    clearReportedErrors();
    await exportContainerImage(harness.context, 'B1');
    expect(reportedErrors.value.map((e) => e.context)).toEqual(['export.image']);
    expect(harness.ui.toast.value).toBe(t('export.image.failed'));
    // Picker path: the picker reports (as `export.saveWrite`) and the export adds nothing.
    share.canSaveWithPicker.mockReturnValue(true);
    share.saveBlobWithPicker.mockImplementation(
      async (_n: string, _m: string, data: Promise<Blob>) => {
        try {
          await data;
          return 'saved';
        } catch (e) {
          reportError('export.saveWrite', e);
          return 'failed';
        }
      },
    );
    clearReportedErrors();
    await exportContainerImage(harness.context, 'B1');
    expect(reportedErrors.value.map((e) => e.context)).toEqual(['export.saveWrite']);
    errorLog.mockRestore();
  });
});
