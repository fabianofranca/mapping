# catalog-page fixture

A library for the component page of the Catalog (stage #4351). The specialization has
`catalogPage` `{ "sections": ["gallery", "doc", "props", "playground"], "header": ["notices"] }`,
two token modes (`light` and `dark`) and one platform (`compose`).

| Type         | What it has                                                                              | What the page shows                                                |
| ------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `card`       | component, document, fields, `code`, `sources`, two examples, a description and a notice | Gallery, Document, Properties and Playground, with the notice only |
| `chip`       | component and fields                                                                     | Gallery, Properties and Playground                                 |
| `bare`       | nothing                                                                                  | the header only                                                    |
| `text-block` | document and fields                                                                      | Document and Properties, no Mode selector                          |

Without `catalogPage`, `card` shows the six sections in the default order (with the id line and the
description) and `bare` shows none.

Tests: `tests/model/catalogPageFixture.test.ts` and `tests/components/catalog/CatalogPageSections.test.tsx`.
