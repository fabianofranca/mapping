# Proposal review: Before and After show the project clean, and created items lose the green tint — 2026-12-05 (épico `epic/review-clean-views`, PR #4100, MCP unchanged, schema v29 unchanged)

Stage #4076.

## Alterado

- In a proposal review (and in the History comparison and the merge review, which share the same views), the canvas toggle **Before** and **After** (**Ours** and **Theirs** in a merge) now draws the project exactly as it is drawn outside the review: no outline, no badge, no ghost, no struck name and no label. The review marks live only in **Both**; selection works as in any view. The rejected update/removal cue that only Before drew (dotted, faded, ✕) is gone from the canvas; the decision stays visible in the list, the Tree, Details and the review bar (#4076, CB1).
- A created marking or image no longer gets a green tint: in **Both** it keeps the solid green outline and the `+` badge with no fill, so a component's drawing shows whole. The quick review's ghost no longer lays a flat fill over its drawings (#4076, CB1).
- The review legend: the **Created** swatch has no tint, the row reads "Created: solid outline and + badge", and a new line says that marks show only in Both (with the toggle's own labels) (#4076, CB1).
- For whoever runs the tester rounds: the scripts R4.3, R8.1b, R13.9, R13.10, R45.2 and the interface map in `docs/TESTING.md` describe the clean Before and After and the no-fill Created marks, and the wording of the Promo banner, the created outline and the created ghost now matches what is drawn (#4076, CB2 and CL1).

## Corrigido

- In Details, after **Reject** on one change, the next click on **Accept** of another change was lost (the focus went to the "Note for the agent" field and hiding the empty field shifted the layout between mouse-down and mouse-up); the first click now decides it, and the note field still takes focus after a rejection by mouse (#4076, CL1).
