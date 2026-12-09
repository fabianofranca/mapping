# catalog-page fixture

A library for the component page of the Catalog (stage #4351). The specialization has
`catalogPage` `{ "sections": ["gallery", "doc", "notes", "props", "playground"], "header": ["notices"], "notesTitle": "Usage guide" }`,
two token modes (`light` and `dark`), one platform (`compose`) and one library document, `guide`.

| Type         | What it has                                                                                                      | What the page shows                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `card`       | component, document, free section (`notes`), fields, `code`, `sources`, two examples, a description and a notice | Gallery, Document, Usage guide, Properties and Playground, with the notice only |
| `chip`       | component and fields                                                                                             | Gallery, Properties and Playground                                              |
| `bare`       | nothing                                                                                                          | the header only                                                                 |
| `text-block` | document and fields                                                                                              | Document and Properties, no Mode selector                                       |

Without `catalogPage`, `card` shows the sections in the default order, `notes` right after `doc`
(with the id line and the description) and `bare` shows none. Without `notesTitle` the free section has
no heading: it is named "Usage notes" by an `aria-label` and the "On this page" index leaves it out.

The free section, `notes/card.md`, holds every block of the Catalog documents (stage #4355): a front
matter (tags, status, date), the seven callouts (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`, a
`DO` and `DONT` pair), a ` ```facts ` block, a task list and a link card list (`mapping://chip` and an
`https://` link). `docs/guide.md`, the `guide` library document, has a front matter and a `[!TIP]`.

Tests: `tests/model/catalogPageFixture.test.ts`, `tests/components/catalog/CatalogPageSections.test.tsx`
and `tests/components/catalog/CatalogNotes.test.tsx`.
