# Catalog page: the wheel scrolls the Catalog window list — 2026-12-07 (épico `epic/catalog-page`, PR #4515, MCP 0.108.0 (minor), schema v30 unchanged)

## Corrigido

- The Catalog window's list scrolls with the wheel (stage #4351).
- The wheel over the Catalog window's component list scrolls the list itself, with the tabs, the Library selector, the validation line and the search box in view; the Palette tab scrolls inside its panel (CP1, #4365).
- The Catalog window no longer grows a horizontal scrollbar at its minimum width (the search field and the component rows now fit), and in the maximized component dialog the "On this page" index sits below the notice instead of under it; the R102 script prints its Setup block without error, names the roles the page exposes (`article`, `nav`) and states what R102.14 expects when the dialog body cannot scroll to the heading (CL1, #4523).

- Code review of #4351: the manual scripts R52 and R81.1 expect `formatVersion` 33 for the fixtures the epic bumped; the notice offset of the maximized page is read from `.catalog-notice` instead of any `role="status"`; the section headings keep a `scroll-margin-top` of the notice's height, so "On this page" no longer leaves a heading under the sticky notice (R102's visual pass no longer calls it a known defect); and the Components list of the Catalog window keeps a floor of about four rows (`--size-catalog-list-min`), the area above it scrolling with the list.

## Adicionado

- Specialization `formatVersion` 33: the optional root key `catalogPage` chooses which sections the Catalog's component page shows (`doc`, `props`, `code`, `sources`, `gallery`, `playground`), in what order, and which optional parts of its header show (`id`, `description`, `notices`). It is kept as written and outside the version contract; `validate_specialization`, `validate_library` and the app's import check it with the same code and `get_specialization` returns it as written. The page itself follows it in the next phase (#4351).
- In the Catalog window's dialog, the component page can be maximized to fill the app window, with an "On this page" index listing its sections (CP4, #4368).
- Test script R102, "Catalog page: sections, maximize and the window's wheel" (16 steps, in full-round block 7) checks the page's sections in the library's order, the empty sections hidden, the Mode selector place, the `catalogPage` errors through the MCP, the Catalog window's wheel and the maximized dialog (CP5, #4369).

## Alterado

- The `dist/index.html` ceiling rose 16 KiB, from 3538944 to 3555328 bytes, by the budget rule (CP4, #4368); above the limits, `bug` #4521 for the owner to review.
- The component page of the Catalog follows `catalogPage`: the sections come in the library's order, a section that is empty for a type is not shown in any library (the six empty-state texts are gone) and the header parts the key leaves out are hidden; the Mode selector sits in the first shown Gallery or Playground heading (CP3, #4367).
