import { describe, expect, it } from 'vitest';
import { reviewShortcutFor, shortcutFor } from '../../src/app/shortcuts';
import { t } from '../../src/i18n';
import { enUS } from '../../src/i18n/en-US';
import { ptBR } from '../../src/i18n/pt-BR';
import { TOOL_WINDOWS, WINDOW_NUMBER } from '../../src/store/toolWindows';
import { comboText, shortcutGroups } from '../../src/ui/shortcutList';
import { toolWindowShortcut } from '../../src/ui/toolWindowMeta';

describe('Help shortcut list (P10)', () => {
  const groups = shortcutGroups();

  it('has one row per tool window, with Ctrl+Shift+N and Alt+N', () => {
    const windows = groups.find((g) => g.id === 'windows');
    for (const id of TOOL_WINDOWS) {
      const n = WINDOW_NUMBER[id];
      if (n === null) continue;
      const row = windows?.rows.find((r) =>
        r.combos.some((c) => comboText(c) === `Ctrl + Shift + ${n}`),
      );
      expect(row, `window ${id}`).toBeDefined();
      expect(row?.combos.map(comboText)).toContain(`Alt + ${n}`);
    }
  });

  it('has no row for Ctrl+Shift+4 or Alt+4 (the List window is gone)', () => {
    const texts = groups.flatMap((g) => g.rows.flatMap((r) => r.combos.map(comboText)));
    expect(texts).not.toContain('Ctrl + Shift + 4');
    expect(texts).not.toContain('Alt + 4');
  });

  it('lists copy, paste and duplicate with their keys', () => {
    const rows = groups.flatMap((g) => g.rows);
    const texts = rows.flatMap((r) => r.combos.map(comboText));
    expect(texts).toContain('Ctrl + C');
    expect(texts).toContain('Ctrl + V');
    expect(texts).toContain('Ctrl + D');
  });

  it('the listed Ctrl+Shift+N really triggers the window', () => {
    for (const id of TOOL_WINDOWS) {
      const n = WINDOW_NUMBER[id];
      if (n === null) continue;
      expect(
        shortcutFor({
          key: String(n),
          code: `Digit${n}`,
          ctrlKey: true,
          metaKey: false,
          shiftKey: true,
          altKey: false,
        }),
      ).toEqual({ kind: 'toggle-window', window: id });
    }
  });

  it('leaves the windows without a number out of the list, and the strip has no shortcut', () => {
    const windows = groups.find((g) => g.id === 'windows');
    const label = t('shortcuts.toggleWindow', { window: t('conversation.title') });
    expect(windows?.rows.some((r) => r.label === label)).toBe(false);
    expect(toolWindowShortcut('conversation')).toBeNull();
    expect(toolWindowShortcut('details')).toBe('Ctrl+Shift+3');
  });

  it('has no view-mode row: Alt+H is free', () => {
    const rows = groups.flatMap((g) => g.rows);
    expect(rows.some((r) => r.combos.some((c) => comboText(c) === 'Alt + H'))).toBe(
      false,
    );
  });

  it('lists the Alt+L lock in the edit section, and it really triggers', () => {
    const edit = groups.find((g) => g.id === 'edit');
    const row = edit?.rows.find((r) => r.combos.some((c) => comboText(c) === 'Alt + L'));
    expect(row).toBeDefined();
    expect(row?.label).toBe(t('shortcuts.toggleLock'));
    expect(
      shortcutFor({
        key: 'l',
        code: 'KeyL',
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: true,
      }),
    ).toEqual({ kind: 'toggle-lock' });
  });

  it('does not list Alt+Shift+A (Arrange left the app), and it triggers nothing', () => {
    const rows = groups.flatMap((g) => g.rows);
    expect(
      rows.some((r) => r.combos.some((c) => comboText(c) === 'Alt + Shift + A')),
    ).toBe(false);
    expect(
      shortcutFor({
        key: 'A',
        code: 'KeyA',
        ctrlKey: false,
        metaKey: false,
        shiftKey: true,
        altKey: true,
      }),
    ).toBeNull();
  });

  it('the listed review shortcuts really trigger', () => {
    const review = groups.find((g) => g.id === 'review');
    const keys = (c: readonly string[]) => {
      const key = c.at(-1) ?? '';
      return {
        key: key.length === 1 ? key.toLowerCase() : key,
        code: key.length === 1 ? `Key${key}` : key,
        ctrlKey: c.includes('Ctrl'),
        metaKey: false,
        shiftKey: c.includes('Shift'),
        altKey: false,
      };
    };
    const combos = review?.rows.flatMap((r) => r.combos) ?? [];
    expect(combos.length).toBe(12);
    for (const c of combos) {
      // The digits belong to a merge review, the other keys to an agent proposal too.
      const origin = /^[12]$/.test(c.at(-1) ?? '') ? 'merge' : 'agent';
      expect(reviewShortcutFor(keys(c), origin), comboText(c)).not.toBeNull();
    }
  });

  it('lists the two merge keys and says they are for a merge', () => {
    const review = shortcutGroups().find((g) => g.id === 'review');
    const rows = ['1', '2'].map((k) =>
      review?.rows.find((r) => r.combos.some((c) => comboText(c) === k)),
    );
    for (const row of rows) expect(row?.label).toContain('merge');
  });

  it('lists the Shift+drag rectangle selection in the edit section', () => {
    const edit = groups.find((g) => g.id === 'edit');
    const row = edit?.rows.find((r) =>
      r.combos.some((c) => comboText(c) === `Shift + ${t('shortcuts.key.drag')}`),
    );
    expect(row).toBeDefined();
    expect(row?.label).toBe(t('shortcuts.selectRect'));
  });

  it('lists the touch alternatives next to the mouse ones (decision 18 of #4733)', () => {
    const edit = shortcutGroups().find((g) => g.id === 'edit');
    const rowOf = (label: string) => edit?.rows.find((r) => r.label === label);
    const texts = (label: string) => rowOf(label)?.combos.map(comboText);
    expect(texts(t('shortcuts.selectRect'))).toContain(t('shortcuts.key.longPressDrag'));
    expect(texts(t('shortcuts.doubleClick'))).toContain(t('shortcuts.key.doubleTap'));
    expect(texts(t('shortcuts.shiftClick'))).toContain(t('shortcuts.key.tapWithMulti'));
    expect(texts(t('shortcuts.contextMenu'))).toEqual([
      t('shortcuts.key.rightButton'),
      t('shortcuts.key.longPress'),
    ]);
  });

  it('has the touch labels in both locales', () => {
    for (const key of [
      'shortcuts.key.longPressDrag',
      'shortcuts.key.longPress',
      'shortcuts.key.doubleTap',
      'shortcuts.key.tapWithMulti',
      'shortcuts.key.rightButton',
      'shortcuts.contextMenu',
    ] as const) {
      expect(enUS[key]).toBeTruthy();
      expect(ptBR[key]).toBeTruthy();
    }
  });

  it('lists the wheel, pan and pointer-zoom rows in the view group', () => {
    const view = groups.find((g) => g.id === 'view');
    const wheel = t('shortcuts.key.wheel');
    const find = (label: string) => view?.rows.find((r) => r.label === label);
    expect(find(t('shortcuts.pan'))?.combos.map(comboText)).toEqual([
      wheel,
      t('shortcuts.key.twoFingers'),
    ]);
    expect(find(t('shortcuts.panSideways'))?.combos.map(comboText)).toEqual([
      `Shift + ${wheel}`,
    ]);
    expect(find(t('shortcuts.zoomPointer'))?.combos.map(comboText)).toEqual([
      `Ctrl + ${wheel}`,
      `⌘ + ${wheel}`,
      t('shortcuts.key.pinch'),
    ]);
  });

  it('lists the Esc that closes Details or Comments, right after the selection Esc', () => {
    const edit = groups.find((g) => g.id === 'edit');
    const labels = edit?.rows.map((r) => r.label) ?? [];
    const at = labels.indexOf(t('shortcuts.escape'));
    expect(labels[at + 1]).toBe(t('shortcuts.escapeWindow'));
    expect(edit?.rows[at + 1]?.combos.map(comboText)).toEqual(['Esc']);
  });

  it('no empty row and no repeated text', () => {
    const labels = groups.flatMap((g) => g.rows.map((r) => r.label));
    expect(new Set(labels).size).toBe(labels.length);
    for (const row of groups.flatMap((g) => g.rows)) {
      expect(row.label.trim()).not.toBe('');
      expect(row.combos.length).toBeGreaterThan(0);
    }
  });

  it('lists Alt+M and Alt+Shift+M in the view section, and they really trigger', () => {
    const view = groups.find((g) => g.id === 'view');
    const row = view?.rows.find((r) => r.label === t('shortcuts.drawingView'));
    expect(row?.combos.map(comboText)).toEqual(['Alt + M', 'Alt + Shift + M']);
    const press = (shiftKey: boolean) =>
      shortcutFor({
        key: 'm',
        code: 'KeyM',
        ctrlKey: false,
        metaKey: false,
        shiftKey,
        altKey: true,
      });
    expect(press(false)).toEqual({ kind: 'cycle-drawing-view', step: 1 });
    expect(press(true)).toEqual({ kind: 'cycle-drawing-view', step: -1 });
  });
});
