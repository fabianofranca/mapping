# Canvas navigation — 2026-11-29 (épico `epic/canvas-navigation`)

## Pendências

- None from TZ1 (#2860): DS impact is none.
- `SettingsDialog` (WH1): the new **Mouse wheel zooms** `Choice` and its hint (`src/ui/SettingsBar.tsx`). No token, icon or control look changes.
- `Atalhos.md` (WH1): the "Zoom and pan" title and the three new rows (`src/ui/shortcutList.ts`).

## Sincronização

Gravado no artefato **Mapping** em 2026-11-29: version 122 (id `1795938177-31eb`), in a single call with the index last (`lastChange` filled in). TZ1 had no DS impact. What went in:

- `SettingsDialog`: the guide (`components/SettingsDialog/README.md`) now describes three `Choice` controls in the `SettingsBar`, the new one being **Mouse wheel zooms** (off by default; the hint says that, on, the wheel without Ctrl or Cmd zooms instead of panning, that two fingers on a trackpad then zoom too and that pinch always zooms; a device preference in `localStorage`; no token, icon or control look change) and the `view.wheelZooms` label key. The `preview.html` gained the unchecked `Choice` in its four states (`height` 5270 to 5500, estimated, not seen in a browser).
- `Atalhos.md`: the "Ver" section now names the Help group "Zoom and pan", with the rows Pan the canvas (wheel or two fingers), Pan sideways (Shift+wheel) and Zoom at the pointer (Ctrl+wheel, Cmd+wheel or pinch), a **Roda e trackpad** paragraph and the Cmd+wheel mention in the intro.
- `HelpDialog` preview (not in the pending list, same origin `src/ui/shortcutList.ts` and `help.shortcuts.intro`): the "Zoom e pan" caption, the three new rows and the intro text "only the selection click and Cmd+wheel use Cmd", in both states (`height` 2726 to 2900, estimated).

## Ficou sem gravar

None.
