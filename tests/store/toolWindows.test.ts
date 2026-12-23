import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BREAKPOINTS } from '../../src/theme/breakpoints';
import { tokenValue } from '../../src/theme/tokens';
import { windowsOfSide } from '../../src/ui/toolWindowMeta';
import {
  RESIZE_STEP,
  WINDOW_LIMITS,
  bottomToolWindow,
  clampStackedHeight,
  conversationWindowHeight,
  resetConversationWindowHeight,
  resizeConversationWindow,
  WINDOW_NUMBER,
  WINDOW_SIDE,
  clampWindowSize,
  fitSideWidths,
  hideToolWindow,
  isToolWindowOpen,
  openToolWindows,
  openWindowOf,
  openWindowsOf,
  resetToolWindowSize,
  resizeToolWindow,
  REVIEW_BOTTOM_DEFAULT,
  setHistoryAvailable,
  enterBottomReview,
  leaveBottomReview,
  enterChangesReviewLayout,
  isToolWindowAvailable,
  leaveChangesReviewLayout,
  setChangesAvailable,
  enterHistoryLayout,
  leaveHistoryLayout,
  setReviewLayout,
  showToolWindow,
  sideWidth,
  toggleToolWindow,
  toolWindowByNumber,
  toolWindowSizes,
  TOOL_WINDOWS,
  isBottomMaximized,
  tableMaximized,
  toggleTableMaximized,
} from '../../src/store/toolWindows';

// State of the tool windows (R4, B1 and B2). The signals are module-level (as in
// `store/settings`), so each test starts from a known state.

const SPACE = { width: 1400, height: 800, otherWidth: 0 };

function reset(): void {
  showToolWindow('tree');
  showToolWindow('details');
  hideToolWindow('incomplete');
  resetToolWindowSize('left', SPACE);
  resetToolWindowSize('right', SPACE);
  resetToolWindowSize('bottom', SPACE);
}

beforeEach(reset);

describe('opening and closing windows', () => {
  it('the left column shows the Tree; hiding it collapses the column', () => {
    expect(openWindowsOf('left')).toEqual(['tree']);
    hideToolWindow('tree');
    expect(openWindowsOf('left')).toEqual([]);
    expect(openWindowOf('left')).toBeNull();
    showToolWindow('tree');
    expect(openWindowsOf('left')).toEqual(['tree']);
  });

  it('there is no Layers window', () => {
    expect((TOOL_WINDOWS as readonly string[]).includes('layers')).toBe(false);
    expect(toolWindowByNumber(2)).toBeNull();
  });

  it('each side shows the open window', () => {
    expect(openWindowOf('left')).toBe('tree');
    expect(openWindowOf('right')).toBe('details');
    expect(openWindowOf('bottom')).toBeNull();
  });

  it('clicking the strip opens and hides', () => {
    toggleToolWindow('incomplete');
    expect(isToolWindowOpen('incomplete')).toBe(true);
    expect(bottomToolWindow.value).toBe('incomplete');
    toggleToolWindow('incomplete');
    expect(isToolWindowOpen('incomplete')).toBe(false);
    expect(openWindowOf('bottom')).toBeNull();
  });

  it('hiding Details zeroes the right width', () => {
    expect(sideWidth('right')).toBe(WINDOW_LIMITS.right.default);
    hideToolWindow('details');
    expect(sideWidth('right')).toBe(0);
    expect(isToolWindowOpen('details')).toBe(false);
  });

  it('the shortcut number only counts for the windows that exist', () => {
    expect(toolWindowByNumber(1)).toBe('tree');
    expect(toolWindowByNumber(3)).toBe('details');
    expect(toolWindowByNumber(4)).toBeNull();
    expect(toolWindowByNumber(2)).toBeNull();
    expect(toolWindowByNumber(5)).toBe('incomplete');
    // Stage #5758 (B2): the Diagnostics (6) and Notices (8) windows left.
    expect(toolWindowByNumber(6)).toBeNull();
    expect(toolWindowByNumber(8)).toBeNull();
    expect(toolWindowByNumber(9)).toBe('catalog');
    expect(toolWindowByNumber(10)).toBeNull();
  });

  it('the Catalog stays alone in the left column', () => {
    showToolWindow('tree');
    showToolWindow('catalog');
    expect(isToolWindowOpen('catalog')).toBe(true);
    expect(isToolWindowOpen('tree')).toBe(false);
    // Opening the Tree gives the column back; the Library leaves.
    showToolWindow('tree');
    expect(isToolWindowOpen('catalog')).toBe(false);
    expect(isToolWindowOpen('tree')).toBe(true);
  });

  it('the bottom window shows one tab at a time', () => {
    showToolWindow('incomplete');
    showToolWindow('proposals');
    expect(bottomToolWindow.value).toBe('proposals');
    expect(openWindowOf('bottom')).toBe('proposals');
    expect(isToolWindowOpen('incomplete')).toBe(false);
    hideToolWindow('proposals');
    expect(openWindowOf('bottom')).toBeNull();
  });
});

describe('tamanhos', () => {
  it('respeita os limites do lado', () => {
    expect(clampWindowSize('left', 100, SPACE)).toBe(WINDOW_LIMITS.left.min);
    expect(clampWindowSize('left', 999, SPACE)).toBe(480);
    expect(clampWindowSize('right', 999, SPACE)).toBe(560);
    expect(clampWindowSize('right', 300, SPACE)).toBe(300);
  });

  it('does not let the canvas go below 360px', () => {
    const tight = { width: 900, height: 800, otherWidth: 360 };
    // 900 − 360 (Details) − 360 (canvas) = 180: the side minimum (180) applies.
    expect(clampWindowSize('left', 480, tight)).toBe(WINDOW_LIMITS.left.min);
    expect(clampWindowSize('left', 480, { ...tight, otherWidth: 280 })).toBe(260);
    // With no space at all, the side minimum applies.
    expect(clampWindowSize('left', 480, { ...tight, width: 400 })).toBe(
      WINDOW_LIMITS.left.min,
    );
  });

  it('the bottom window goes up to 60% of the height', () => {
    expect(clampWindowSize('bottom', 999, SPACE)).toBe(480);
    expect(clampWindowSize('bottom', 50, SPACE)).toBe(WINDOW_LIMITS.bottom.min);
  });

  it('resizing stores the clamped size and the default comes back', () => {
    resizeToolWindow('left', WINDOW_LIMITS.left.default + RESIZE_STEP, SPACE);
    expect(toolWindowSizes.value.left).toBe(WINDOW_LIMITS.left.default + RESIZE_STEP);
    resizeToolWindow('left', 10_000, SPACE);
    expect(toolWindowSizes.value.left).toBe(480);
    resetToolWindowSize('left', SPACE);
    expect(toolWindowSizes.value.left).toBe(WINDOW_LIMITS.left.default);
  });
});

describe('divider between stacked windows', () => {
  it('neither window goes below the minimum', () => {
    expect(clampStackedHeight(10, 800, 96)).toBe(96);
    expect(clampStackedHeight(900, 800, 96)).toBe(704);
    expect(clampStackedHeight(300, 800, 96)).toBe(300);
    // Column smaller than the two minimum heights: the minimum applies.
    expect(clampStackedHeight(300, 150, 96)).toBe(96);
  });
});

describe('bottom window in review mode (size-tw-bottom-review)', () => {
  it('Proposals is the 7th window, in the bottom strip', () => {
    expect(toolWindowByNumber(7)).toBe('proposals');
    showToolWindow('proposals');
    expect(bottomToolWindow.value).toBe('proposals');
    hideToolWindow('proposals');
  });

  it('starts larger in review and stores the height of each mode separately', () => {
    const normal = toolWindowSizes.value.bottom;
    setReviewLayout(true);
    expect(toolWindowSizes.value.bottom).toBe(REVIEW_BOTTOM_DEFAULT);
    resizeToolWindow('bottom', 300, SPACE);
    expect(toolWindowSizes.value.bottom).toBe(300);
    setReviewLayout(false);
    expect(toolWindowSizes.value.bottom).toBe(normal);
    setReviewLayout(true);
    expect(toolWindowSizes.value.bottom).toBe(300);
    // Double click on the divider goes back to the mode default.
    resetToolWindowSize('bottom', SPACE);
    expect(toolWindowSizes.value.bottom).toBe(REVIEW_BOTTOM_DEFAULT);
    setReviewLayout(false);
  });
});

describe('stored layout with the old Library id', () => {
  it('library becomes catalog when reading localStorage', async () => {
    localStorage.setItem(
      'mapping.toolWindows',
      JSON.stringify({ open: ['library', 'details', 'inexistente'] }),
    );
    vi.resetModules();
    try {
      const fresh = await import('../../src/store/toolWindows');
      expect(fresh.isToolWindowOpen('catalog')).toBe(true);
      expect(fresh.isToolWindowOpen('details')).toBe(true);
      expect(fresh.isToolWindowOpen('tree')).toBe(false);
    } finally {
      localStorage.removeItem('mapping.toolWindows');
      vi.resetModules();
    }
  });
});

describe('stored layout with a window that left (stage #5758, decision 2)', () => {
  it.each(['notices', 'diagnostics'])(
    'a stored %s opens with the bottom panel closed',
    async (id) => {
      localStorage.setItem(
        'mapping.toolWindows',
        JSON.stringify({ open: ['tree', 'details', id], bottomTab: id }),
      );
      vi.resetModules();
      try {
        const fresh = await import('../../src/store/toolWindows');
        expect(fresh.openWindowOf('bottom')).toBeNull();
        expect([...fresh.openToolWindows.value].sort()).toEqual(['details', 'tree']);
      } finally {
        localStorage.removeItem('mapping.toolWindows');
        vi.resetModules();
      }
    },
  );
});

describe('Details collapse in the compact window', () => {
  it('only applies on the first visit: once Details is reopened, a new call (another project) does not collapse it', async () => {
    localStorage.removeItem('mapping.toolWindows');
    vi.resetModules();
    try {
      const fresh = await import('../../src/store/toolWindows');
      fresh.collapseDetailsOnCompact();
      expect(fresh.isToolWindowOpen('details')).toBe(false);
      fresh.showToolWindow('details');
      fresh.collapseDetailsOnCompact();
      expect(fresh.isToolWindowOpen('details')).toBe(true);
    } finally {
      localStorage.removeItem('mapping.toolWindows');
      vi.resetModules();
    }
  });
});

describe('stored layout with the removed List window', () => {
  async function load(layout: object) {
    localStorage.setItem('mapping.toolWindows', JSON.stringify(layout));
    vi.resetModules();
    try {
      return await import('../../src/store/toolWindows');
    } finally {
      localStorage.removeItem('mapping.toolWindows');
      vi.resetModules();
    }
  }

  it('a stored open List opens with the bottom panel closed, the rest as stored', async () => {
    const fresh = await load({ open: ['tree', 'details', 'list'], bottomTab: 'list' });
    expect([...fresh.openToolWindows.value].sort()).toEqual(['details', 'tree']);
    expect(fresh.openWindowOf('bottom')).toBeNull();
    expect(fresh.openWindowsOf('left')).toEqual(['tree']);
    expect(fresh.openWindowsOf('right')).toEqual(['details']);
  });

  it('a stored List tab falls back to Incomplete, without opening it', async () => {
    const fresh = await load({ open: ['catalog'], bottomTab: 'list' });
    expect(fresh.bottomToolWindow.value).toBe('incomplete');
    expect(fresh.openWindowOf('bottom')).toBeNull();
    expect([...fresh.openToolWindows.value]).toEqual(['catalog']);
  });

  it('there is no List window, under any number', () => {
    expect((TOOL_WINDOWS as readonly string[]).includes('list')).toBe(false);
    expect(toolWindowByNumber(4)).toBeNull();
  });
});

describe('stored height of the bottom window in review', () => {
  async function loadWith(bottomReview: number) {
    localStorage.setItem('mapping.toolWindows', JSON.stringify({ bottomReview }));
    vi.resetModules();
    try {
      const fresh = await import('../../src/store/toolWindows');
      fresh.setReviewLayout(true);
      return {
        fallback: fresh.REVIEW_BOTTOM_DEFAULT,
        bottom: fresh.toolWindowSizes.value.bottom,
      };
    } finally {
      localStorage.removeItem('mapping.toolWindows');
      vi.resetModules();
    }
  }

  it('the new default is lower than the old 344', () => {
    expect(REVIEW_BOTTOM_DEFAULT).toBeLessThan(344);
  });

  it('whoever has 344 stored (the old default) moves to the new default', async () => {
    const { fallback, bottom } = await loadWith(344);
    expect(fallback).toBeLessThan(344);
    expect(bottom).toBe(fallback);
  });

  it('any other stored value stays', async () => {
    const { bottom } = await loadWith(300);
    expect(bottom).toBe(300);
  });
});

describe('fitSideWidths', () => {
  it('keeps the widths when they fit or when the area was not measured', () => {
    expect(fitSideWidths(264, 360, 1400)).toEqual({ left: 264, right: 360 });
    expect(fitSideWidths(264, 360, 0)).toEqual({ left: 264, right: 360 });
  });

  it('shrinks the right first and then the left, down to the minimum of each', () => {
    expect(fitSideWidths(264, 560, 1000)).toEqual({ left: 264, right: 376 });
    expect(fitSideWidths(480, 560, 900)).toEqual({ left: 260, right: 280 });
  });

  it('from 900px on the canvas keeps its minimum and the sides never invade it', () => {
    const canvasMin = Number.parseFloat(tokenValue('size-canvas-min', 'light'));
    for (const avail of [820, 900, 1000]) {
      const { left, right } = fitSideWidths(480, 560, avail);
      expect(left + right + canvasMin).toBeLessThanOrEqual(avail);
      expect(left).toBeGreaterThanOrEqual(WINDOW_LIMITS.left.min);
      expect(right).toBeGreaterThanOrEqual(WINDOW_LIMITS.right.min);
    }
  });

  it('at the app minimum width the minimums of both sides and the canvas fit between the strips (#1464)', () => {
    // 900px of window minus the two strips: it is the area that `fitSideWidths` receives. If the
    // minimums add up to more, the right window goes under the strip and covers the X.
    const stripe = Number.parseFloat(tokenValue('size-stripe', 'light'));
    const canvasMin = Number.parseFloat(tokenValue('size-canvas-min', 'light'));
    const avail = BREAKPOINTS.appMin - 2 * stripe;
    expect(
      WINDOW_LIMITS.left.min + WINDOW_LIMITS.right.min + canvasMin,
    ).toBeLessThanOrEqual(avail);
    const fit = fitSideWidths(WINDOW_LIMITS.left.max, WINDOW_LIMITS.right.max, avail);
    expect(fit.left + fit.right + canvasMin).toBeLessThanOrEqual(avail);
  });

  it('a collapsed side (0) neither takes up space nor gets cut', () => {
    expect(fitSideWidths(0, 560, 700)).toEqual({ left: 0, right: 340 });
    expect(fitSideWidths(480, 0, 600)).toEqual({ left: 240, right: 0 });
  });
});

describe('malformed stored layout (#943)', () => {
  const malformed: readonly [string, unknown][] = [
    ['string', 'tree'],
    ['number', 5],
    ['null', null],
    ['object', { tree: true }],
  ];

  it.each(malformed)(
    'open %s falls back to the default, without exception',
    async (_name, open) => {
      localStorage.setItem('mapping.toolWindows', JSON.stringify({ open }));
      vi.resetModules();
      try {
        const fresh = await import('../../src/store/toolWindows');
        expect(fresh.isToolWindowOpen('tree')).toBe(true);
        expect(fresh.isToolWindowOpen('details')).toBe(true);
        expect(fresh.isToolWindowOpen('incomplete')).toBe(false);
      } finally {
        localStorage.removeItem('mapping.toolWindows');
        vi.resetModules();
      }
    },
  );

  it('a stored layout that names the removed layers window opens without it', async () => {
    localStorage.setItem(
      'mapping.toolWindows',
      JSON.stringify({ open: ['tree', 'layers', 'details'], layersHeight: 300 }),
    );
    vi.resetModules();
    try {
      const fresh = await import('../../src/store/toolWindows');
      expect(fresh.openWindowsOf('left')).toEqual(['tree']);
      expect(fresh.isToolWindowOpen('details')).toBe(true);
      expect([...fresh.openToolWindows.value].sort()).toEqual(['details', 'tree']);
    } finally {
      localStorage.removeItem('mapping.toolWindows');
      vi.resetModules();
    }
  });

  it('the default open windows are Tree and Details', async () => {
    localStorage.removeItem('mapping.toolWindows');
    vi.resetModules();
    try {
      const fresh = await import('../../src/store/toolWindows');
      expect([...fresh.openToolWindows.value].sort()).toEqual(['details', 'tree']);
    } finally {
      vi.resetModules();
    }
  });

  it('open with items that are not text ignores only those items', async () => {
    localStorage.setItem(
      'mapping.toolWindows',
      JSON.stringify({ open: [1, null, 'incomplete'] }),
    );
    vi.resetModules();
    try {
      const fresh = await import('../../src/store/toolWindows');
      expect(fresh.isToolWindowOpen('incomplete')).toBe(true);
      expect(fresh.isToolWindowOpen('tree')).toBe(false);
    } finally {
      localStorage.removeItem('mapping.toolWindows');
      vi.resetModules();
    }
  });
});

describe('Conversation window (right column)', () => {
  const reset2 = () => {
    hideToolWindow('conversation');
    resetConversationWindowHeight(800);
  };
  beforeEach(reset2);

  it('is on the right and stacks with Details, in either order', () => {
    expect(WINDOW_SIDE.conversation).toBe('right');
    showToolWindow('conversation');
    expect(openWindowsOf('right')).toEqual(['details', 'conversation']);
    hideToolWindow('details');
    expect(openWindowsOf('right')).toEqual(['conversation']);
    showToolWindow('details');
    expect(openWindowsOf('right')).toEqual(['details', 'conversation']);
    expect(isToolWindowOpen('details')).toBe(true);
  });

  it('has no shortcut number and never comes from toolWindowByNumber', () => {
    expect(WINDOW_NUMBER.conversation).toBeNull();
    for (let n = 0; n <= 10; n++) expect(toolWindowByNumber(n)).not.toBe('conversation');
  });

  it('stores its height, clamped to 160 each in the right column, and resets', () => {
    const initial = conversationWindowHeight.value;
    expect(initial).toBe(
      Number.parseInt(tokenValue('size-tw-conversation', 'light'), 10),
    );
    expect(initial).toBe(320);
    resizeConversationWindow(initial + RESIZE_STEP, 800);
    expect(conversationWindowHeight.value).toBe(initial + RESIZE_STEP);
    resizeConversationWindow(10, 800);
    expect(conversationWindowHeight.value).toBe(160);
    resizeConversationWindow(10_000, 800);
    expect(conversationWindowHeight.value).toBe(640);
    resetConversationWindowHeight(800);
    expect(conversationWindowHeight.value).toBe(initial);
  });

  it('clampStackedHeight keeps 160 in the right column and 96 in the left', () => {
    expect(clampStackedHeight(10, 800, 160)).toBe(160);
    expect(clampStackedHeight(10, 800, 96)).toBe(96);
  });
});

describe('the History window (stage #3219, decision 14)', () => {
  beforeEach(() => {
    setHistoryAvailable(false);
    hideToolWindow('history');
  });

  it('is a bottom window with no shortcut number', () => {
    expect(WINDOW_SIDE.history).toBe('bottom');
    expect(WINDOW_NUMBER.history).toBeNull();
    for (let n = 0; n <= 10; n++) expect(toolWindowByNumber(n)).not.toBe('history');
  });

  it('only exists where the project has a History (a folder project, with the features)', () => {
    expect(windowsOfSide('bottom')).not.toContain('history');
    showToolWindow('history');
    expect(isToolWindowOpen('history')).toBe(false);
    expect(openWindowsOf('bottom')).toEqual([]);
    setHistoryAvailable(true);
    expect(windowsOfSide('bottom')).toContain('history');
    expect(isToolWindowOpen('history')).toBe(true);
    expect(openWindowsOf('bottom')).toEqual(['history']);
    setHistoryAvailable(false);
    expect(openWindowsOf('bottom')).toEqual([]);
  });

  it('shares the bottom window with the other tabs: one at a time', () => {
    setHistoryAvailable(true);
    showToolWindow('incomplete');
    showToolWindow('history');
    expect(openWindowsOf('bottom')).toEqual(['history']);
    showToolWindow('incomplete');
    expect(openWindowsOf('bottom')).toEqual(['incomplete']);
  });
});

describe('Table window (TW3)', () => {
  afterEach(() => {
    if (tableMaximized.value) toggleTableMaximized();
    hideToolWindow('table');
  });

  it('is the last window, at the bottom, without a shortcut number', () => {
    expect(TOOL_WINDOWS[TOOL_WINDOWS.length - 1]).toBe('table');
    expect(WINDOW_SIDE.table).toBe('bottom');
    expect(WINDOW_NUMBER.table).toBeNull();
    for (let n = 0; n <= 9; n++) expect(toolWindowByNumber(n)).not.toBe('table');
  });

  it('tableMaximized defaults to false, toggles, persists and is read back', async () => {
    expect(tableMaximized.value).toBe(false);
    toggleTableMaximized();
    expect(tableMaximized.value).toBe(true);
    const stored = JSON.parse(localStorage.getItem('mapping.toolWindows') ?? '{}');
    expect(stored.tableMaximized).toBe(true);
    vi.resetModules();
    try {
      const fresh = await import('../../src/store/toolWindows');
      expect(fresh.tableMaximized.value).toBe(true);
    } finally {
      vi.resetModules();
    }
  });

  it('a non-boolean stored value reads as false', async () => {
    localStorage.setItem(
      'mapping.toolWindows',
      JSON.stringify({ tableMaximized: 'yes' }),
    );
    vi.resetModules();
    try {
      const fresh = await import('../../src/store/toolWindows');
      expect(fresh.tableMaximized.value).toBe(false);
    } finally {
      localStorage.removeItem('mapping.toolWindows');
      vi.resetModules();
    }
  });

  it('isBottomMaximized needs the flag and Table as the visible bottom window', () => {
    toggleTableMaximized();
    showToolWindow('incomplete');
    expect(isBottomMaximized()).toBe(false);
    showToolWindow('table');
    expect(isBottomMaximized()).toBe(true);
    hideToolWindow('table');
    expect(isBottomMaximized()).toBe(false);
  });

  it('resizing or resetting the bottom window clears the flag', () => {
    showToolWindow('table');
    toggleTableMaximized();
    resizeToolWindow('bottom', 300, SPACE);
    expect(tableMaximized.value).toBe(false);
    toggleTableMaximized();
    resetToolWindowSize('bottom', SPACE);
    expect(tableMaximized.value).toBe(false);
  });

  it('resizing the bottom window while another tab is visible keeps the flag', () => {
    toggleTableMaximized();
    showToolWindow('incomplete');
    resizeToolWindow('bottom', 300, SPACE);
    expect(tableMaximized.value).toBe(true);
    showToolWindow('table');
    expect(isBottomMaximized()).toBe(true);
  });

  it('a resize to the same size writes nothing to localStorage', () => {
    resizeToolWindow('bottom', 300, SPACE);
    const spy = vi.spyOn(Storage.prototype, 'setItem');
    try {
      resizeToolWindow('bottom', 300, SPACE);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('the Changes window (stage #4338, HC4, decision 18)', () => {
  const stored = (): { open: string[] } =>
    JSON.parse(localStorage.getItem('mapping.toolWindows') ?? '{}');

  afterEach(() => {
    leaveHistoryLayout();
    setChangesAvailable(false);
    hideToolWindow('changes');
  });

  it('is a left window with no shortcut number', () => {
    expect(WINDOW_SIDE.changes).toBe('left');
    expect(WINDOW_NUMBER.changes).toBeNull();
    for (let n = 0; n <= 10; n++) expect(toolWindowByNumber(n)).not.toBe('changes');
  });

  it('is available only after setChangesAvailable(true)', () => {
    showToolWindow('changes');
    expect(isToolWindowOpen('changes')).toBe(false);
    expect(windowsOfSide('left')).not.toContain('changes');
    setChangesAvailable(true);
    expect(isToolWindowOpen('changes')).toBe(true);
    expect(windowsOfSide('left')).toContain('changes');
    setChangesAvailable(false);
    expect(openWindowsOf('left')).toEqual([]);
  });

  it('shows one left window at a time: Changes, Tree and Catalog hide each other', () => {
    setChangesAvailable(true);
    showToolWindow('changes');
    expect(openWindowsOf('left')).toEqual(['changes']);
    showToolWindow('tree');
    expect(openWindowsOf('left')).toEqual(['tree']);
    showToolWindow('changes');
    expect(openWindowsOf('left')).toEqual(['changes']);
    showToolWindow('catalog');
    expect(openWindowsOf('left')).toEqual(['catalog']);
    showToolWindow('tree');
    expect(openWindowsOf('left')).toEqual(['tree']);
  });

  it('entering the History layout remembers the left windows and shows Changes', () => {
    setChangesAvailable(true);
    showToolWindow('tree');
    enterHistoryLayout();
    expect(openWindowsOf('left')).toEqual(['changes']);
    // A second view keeps what the person left.
    enterHistoryLayout();
    expect(openWindowsOf('left')).toEqual(['changes']);
    showToolWindow('tree');
    enterHistoryLayout();
    expect(openWindowsOf('left')).toEqual(['tree']);
  });

  it('leaving restores the remembered windows only if Changes was showing', () => {
    setChangesAvailable(true);
    showToolWindow('tree');
    enterHistoryLayout();
    leaveHistoryLayout();
    expect(openWindowsOf('left')).toEqual(['tree']);
    expect(openToolWindowsHas('changes')).toBe(false);

    hideToolWindow('tree');
    enterHistoryLayout();
    expect(openWindowsOf('left')).toEqual(['changes']);
    leaveHistoryLayout();
    expect(openWindowsOf('left')).toEqual([]);

    showToolWindow('tree');
    enterHistoryLayout();
    hideToolWindow('changes');
    leaveHistoryLayout();
    // The person closed Changes and opened nothing else: the Tree comes back with the project.
    expect(openWindowsOf('left')).toEqual(['tree']);
    hideToolWindow('tree');

    showToolWindow('tree');
    enterHistoryLayout();
    showToolWindow('catalog');
    leaveHistoryLayout();
    expect(openWindowsOf('left')).toEqual(['catalog']);
  });

  it('persist never writes changes and writes the remembered windows while it shows', () => {
    setChangesAvailable(true);
    showToolWindow('tree');
    enterHistoryLayout();
    // Entering writes nothing; the next write (any window) leaves Changes out and keeps the Tree.
    showToolWindow('details');
    expect(stored().open).not.toContain('changes');
    expect(stored().open).toContain('tree');
    expect(stored().open).toContain('details');
    // Closing Changes for more canvas keeps the Tree in the stored layout.
    hideToolWindow('changes');
    expect(stored().open).not.toContain('changes');
    expect(stored().open).toContain('tree');
    // A left window the person opened in the History view takes the column's place.
    showToolWindow('catalog');
    expect(stored().open).toContain('catalog');
    expect(stored().open).not.toContain('tree');
  });

  it('entering and leaving the History layout write nothing', () => {
    setChangesAvailable(true);
    showToolWindow('tree');
    const before = localStorage.getItem('mapping.toolWindows');
    enterHistoryLayout();
    expect(localStorage.getItem('mapping.toolWindows')).toBe(before);
    leaveHistoryLayout();
    expect(localStorage.getItem('mapping.toolWindows')).toBe(before);
  });

  it('a stored changes is dropped on read', async () => {
    localStorage.setItem(
      'mapping.toolWindows',
      JSON.stringify({ open: ['changes', 'details'] }),
    );
    vi.resetModules();
    try {
      const fresh = await import('../../src/store/toolWindows');
      fresh.setChangesAvailable(true);
      expect(fresh.openToolWindows.value.has('changes')).toBe(false);
      expect(fresh.openToolWindows.value.has('details')).toBe(true);
    } finally {
      localStorage.removeItem('mapping.toolWindows');
      vi.resetModules();
    }
  });
});

function openToolWindowsHas(id: 'changes'): boolean {
  return openToolWindows.value.has(id);
}

describe('the Changes window of a merge or restore review (stage #5229, RV6, D37)', () => {
  afterEach(() => {
    leaveChangesReviewLayout();
    setChangesAvailable(false);
    hideToolWindow('changes');
  });

  it('is available while a merge review is open, with no History view', () => {
    showToolWindow('tree');
    expect(isToolWindowAvailable('changes')).toBe(false);
    enterChangesReviewLayout();
    expect(isToolWindowAvailable('changes')).toBe(true);
    expect(openWindowsOf('left')).toEqual(['changes']);
    // `App` keeps the History flag in step on every render: it must not turn the merge's off.
    setChangesAvailable(false);
    expect(isToolWindowAvailable('changes')).toBe(true);
  });

  it('leaving brings the left windows back and removes the window', () => {
    showToolWindow('tree');
    enterChangesReviewLayout();
    leaveChangesReviewLayout();
    expect(isToolWindowAvailable('changes')).toBe(false);
    expect(openWindowsOf('left')).toEqual(['tree']);
  });
});

describe('the bottom window during a merge review (#5731, decision 33)', () => {
  const stored = (): { open: string[]; bottomTab: string } =>
    JSON.parse(localStorage.getItem('mapping.toolWindows') ?? '{}') as {
      open: string[];
      bottomTab: string;
    };

  beforeEach(() => {
    setHistoryAvailable(true);
  });
  afterEach(() => {
    leaveBottomReview();
    setHistoryAvailable(false);
    hideToolWindow('history');
    hideToolWindow('proposals');
  });

  it('entering closes the bottom and leaving puts History back', () => {
    showToolWindow('history');
    enterBottomReview();
    expect(openWindowOf('bottom')).toBeNull();
    leaveBottomReview();
    expect(openWindowOf('bottom')).toBe('history');
    expect(bottomToolWindow.value).toBe('history');
  });

  it('closed before, closed after, on the same tab', () => {
    showToolWindow('history');
    hideToolWindow('history');
    enterBottomReview();
    showToolWindow('proposals');
    leaveBottomReview();
    expect(openWindowOf('bottom')).toBeNull();
    expect(bottomToolWindow.value).toBe('history');
  });

  it('a window opened during the review gives way to the remembered one', () => {
    showToolWindow('history');
    enterBottomReview();
    showToolWindow('incomplete');
    expect(openWindowOf('bottom')).toBe('incomplete');
    leaveBottomReview();
    expect(openWindowsOf('bottom')).toEqual(['history']);
  });

  it('entering twice keeps the first memory', () => {
    showToolWindow('history');
    enterBottomReview();
    showToolWindow('incomplete');
    enterBottomReview();
    leaveBottomReview();
    expect(openWindowOf('bottom')).toBe('history');
  });

  it('what is stored during the review is what was remembered', () => {
    showToolWindow('history');
    enterBottomReview();
    showToolWindow('incomplete');
    expect(stored().bottomTab).toBe('history');
    expect(stored().open).toContain('history');
    expect(stored().open).not.toContain('incomplete');
  });

  it('the bottom has its normal height in a merge and the review one in an agent review', () => {
    const normal = toolWindowSizes.value.bottom;
    enterBottomReview();
    showToolWindow('incomplete');
    setReviewLayout(false);
    expect(toolWindowSizes.value.bottom).toBe(normal);
    leaveBottomReview();
    setReviewLayout(true);
    expect(toolWindowSizes.value.bottom).toBe(REVIEW_BOTTOM_DEFAULT);
    setReviewLayout(false);
  });
});
