import type { Locale } from '../store/settings';

/** Content block of the "Help → Specializations" page. */
export type HelpBlock =
  | { readonly kind: 'p'; readonly text: string }
  | { readonly kind: 'list'; readonly items: readonly string[] }
  | {
      readonly kind: 'terms';
      readonly items: readonly { readonly term: string; readonly text: string }[];
    }
  | { readonly kind: 'code'; readonly code: string };

export interface HelpSection {
  readonly id: string;
  readonly title: string;
  readonly blocks: readonly HelpBlock[];
}

/**
 * Excerpt of the SDUI example. The sample text is in English, the base language of the page;
 * `inPtBR` gives the pt-BR page the same excerpt with the prose in Portuguese (ids, keys and
 * structure are the file format and stay the same in both languages).
 */
const SDUI_EXCERPT = `{
  "format": "mapping-spec",
  "formatVersion": 5,
  "id": "sdui",
  "name": "SDUI",
  "version": 3,
  "platforms": [
    {
      "id": "android",
      "name": "Android",
      "language": "kotlin",
      "repo": {
        "url": "https://github.com/org/app-android",
        "urlTemplate": "https://github.com/org/app-android/blob/v3/{path}",
        "ref": "v3"
      }
    },
    {
      "id": "bff",
      "name": "BFF",
      "language": "kotlin",
      "repo": {
        "url": "https://github.com/org/bff",
        "urlTemplate": "https://github.com/org/bff/blob/v3/{path}",
        "ref": "v3"
      }
    }
  ],
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "allowedChildren": [
            "onClick"
          ],
          "fields": [
            {
              "key": "id",
              "type": "string",
              "required": true
            },
            {
              "key": "estilo",
              "type": "enum",
              "options": [
                "primary",
                "secondary"
              ],
              "default": "primary"
            }
          ],
          "code": {
            "android": {
              "symbol": "com.app.ds.DSButton",
              "path": "app/src/main/java/com/app/ds/DSButton.kt",
              "params": {
                "id": "testId",
                "estilo": "style"
              },
              "values": {
                "estilo": {
                  "primary": "ButtonStyle.Primary",
                  "secondary": "ButtonStyle.Secondary"
                }
              }
            },
            "bff": {
              "symbol": "com.app.bff.sdui.button",
              "path": "src/main/kotlin/com/app/bff/sdui/Components.kt",
              "params": {
                "id": "id",
                "estilo": "variant"
              },
              "notes": "The function returns the component node in the screen JSON."
            }
          }
        },
        {
          "id": "input",
          "name": "Input",
          "fields": [
            {
              "key": "id",
              "type": "string",
              "required": true
            },
            {
              "key": "dado",
              "type": "ref",
              "accepts": {
                "tags": [
                  "data-field"
                ],
                "free": true
              }
            }
          ],
          "code": {
            "android": {
              "symbol": "com.app.ds.DSTextField",
              "path": "app/src/main/java/com/app/ds/DSTextField.kt",
              "params": {
                "id": "testId"
              }
            },
            "bff": {
              "symbol": "com.app.bff.sdui.input",
              "path": "src/main/kotlin/com/app/bff/sdui/Components.kt",
              "params": {
                "id": "id"
              },
              "notes": "The function returns the component node in the screen JSON."
            }
          }
        }
      ]
    },
    {
      "id": "eventos",
      "name": "Events",
      "color": "#FB8C00",
      "annotationTypes": [
        {
          "id": "onClick",
          "name": "onClick",
          "requiresOwner": true,
          "fields": [
            {
              "key": "acao",
              "type": "enum",
              "options": [
                "navigate",
                "submit"
              ],
              "required": true
            }
          ],
          "code": {
            "android": {
              "symbol": "com.app.ds.OnClick",
              "path": "app/src/main/java/com/app/ds/OnClick.kt",
              "params": {
                "acao": "action"
              }
            },
            "bff": {
              "symbol": "com.app.bff.sdui.onClick",
              "path": "src/main/kotlin/com/app/bff/sdui/Events.kt",
              "params": {
                "acao": "action"
              },
              "notes": "The function returns the event node in the screen JSON."
            }
          }
        }
      ]
    }
  ]
}`;

/** Excerpt of a v6 specialization: the preset container sizes (`containers`). */
const CONTAINERS_EXCERPT = `{
  "formatVersion": 6,
  "containers": [
    { "id": "phone", "name": "Phone", "width": 360, "height": 800 },
    { "id": "tablet", "name": "Tablet", "width": 800, "height": 1280, "background": "#FAFAFA" }
  ]
}`;

/** Excerpt of a v21 specialization: container classes (`containerClasses`) and the choice on a ready-made size. */
const CONTAINER_CLASSES_EXCERPT = `{
  "formatVersion": 21,
  "containerClasses": [
    {
      "id": "platform",
      "name": "Platform",
      "classes": [
        { "id": "android", "name": "Android" },
        { "id": "ios", "name": "iOS" },
        { "id": "web", "name": "Web" }
      ]
    },
    {
      "id": "window",
      "name": "Window",
      "by": "width",
      "classes": [
        { "id": "compact", "name": "Compact", "below": 600 },
        { "id": "medium", "name": "Medium", "below": 840 },
        { "id": "expanded", "name": "Expanded" }
      ]
    }
  ],
  "containers": [
    { "id": "phone", "name": "Phone", "width": 412, "height": 917, "classes": { "platform": "android" } }
  ]
}`;

/** Excerpt of a v21 specialization: the container classes a type is meant for (`appliesIn`). */
const APPLIES_IN_EXCERPT = `{
  "id": "sheet",
  "name": "Sheet",
  "appliesIn": { "platform": ["android", "ios"] },
  "fields": [{ "key": "title", "label": "Title", "type": "string" }]
}`;

/** Excerpt of a v30 specialization: when to use a type (`usage`). */
const USAGE_EXCERPT = `{
  "id": "button",
  "name": "Button",
  "usage": {
    "when": "An action the person takes on the screen. The primary variant is the main action of a view: one per view.",
    "whenNot": "To go to another place inside a text, use a link.",
    "aliases": ["action", "call to action"],
    "emphasis": {
      "field": "variant",
      "high": ["primary"],
      "medium": ["secondary"],
      "low": ["ghost"]
    },
    "related": ["floating-action", "icon-button", "link"]
  },
  "fields": [
    { "key": "variant", "label": "Variant", "type": "enum", "options": ["primary", "secondary", "ghost"] }
  ]
}`;

/** Excerpt of a v31 field: `appearance` on a `color` field. */
const APPEARANCE_EXCERPT = `{
  "key": "accent",
  "type": "color",
  "default": "#6750A4",
  "appearance": true
}`;

/** Excerpt of a v31 type: example `styles`. */
const STYLES_EXCERPT = `{
  "id": "button",
  "name": "Button",
  "fields": [
    { "key": "label", "type": "string" },
    { "key": "accent", "type": "color", "default": "#6750A4" },
    { "key": "leading", "type": "icon" }
  ],
  "styles": [
    {
      "name": "Primary",
      "description": "The main action of a screen.",
      "values": { "accent": "#6750A4", "leading": "check" }
    },
    { "name": "Quiet", "values": { "accent": "#79747E" } }
  ]
}`;

/** Excerpt of a v33 specialization: the component page of the Catalog (`catalogPage`). */
const CATALOG_PAGE_EXCERPT = `{
  "formatVersion": 33,
  "catalogPage": {
    "sections": ["gallery", "doc", "props", "playground"],
    "header": ["notices"]
  }
}`;

/** Excerpt of a v32 specialization: the screen patterns (`patterns`). */
const PATTERNS_EXCERPT = `{
  "formatVersion": 32,
  "patterns": [
    {
      "id": "team-list",
      "name": "Team list",
      "description": "A screen that lists the people of a team, one row each, with a way to open one of them.",
      "when": "A screen that shows the people of a team and lets the person open one of them.",
      "whenNot": "To edit one person, use a form; for a table of figures, use a data table.",
      "aliases": ["people list", "members"],
      "file": "patterns/ui-team-list.json",
      "doc": "patterns/ui-team-list.md",
      "appliesIn": { "window": ["compact", "medium"] }
    }
  ]
}`;

/** Excerpt of a v7 specialization: the floating type (`floating`). */
const FLOATING_EXCERPT = `{
  "formatVersion": 7,
  "layers": [
    {
      "id": "notes",
      "name": "Notes",
      "color": "#F5C400",
      "annotationTypes": [
        {
          "id": "note",
          "name": "Note",
          "floating": true,
          "fields": [{ "key": "text", "label": "Text", "type": "string", "required": true }]
        }
      ]
    }
  ]
}`;

/** Excerpt of a v25 specialization: the decorative type (`decorative`). */
const DECORATIVE_EXCERPT = `{
  "formatVersion": 25,
  "layers": [
    {
      "id": "notes",
      "name": "Notes",
      "color": "#F5C400",
      "annotationTypes": [
        {
          "id": "frame",
          "name": "Frame",
          "decorative": true,
          "component": "components/frame.json",
          "fields": [{ "key": "color", "label": "Color", "type": "string" }]
        }
      ]
    }
  ]
}`;

/** Excerpt of a v36 specialization: the arrow look of a type (`arrows`). */
const ARROWS_EXCERPT = `{
  "id": "note",
  "name": "Note",
  "floating": true,
  "arrows": { "line": "dashed", "end": "dot" }
}`;

/** Excerpt of a v7 specialization: the type applied to the arrow (`appliesTo`). */
const APPLIES_TO_EXCERPT = `{
  "id": "deep-link",
  "name": "Deep link",
  "appliesTo": ["arrow"],
  "fields": [{ "key": "uri", "label": "URI", "type": "string", "required": true }]
}`;

/** Excerpt of a v10 specialization: notices (`notices`) on a type and a field. */
const NOTICES_EXCERPT = `{
  "id": "alert",
  "name": "Alert",
  "notices": [
    {
      "kind": "pending",
      "message": "The contract accepts avatarVariant; the BFF SDK does not have it yet.",
      "since": "2026-11-04",
      "ref": "cross/sdui/all/pe-core/base/plugins/alert.md"
    }
  ],
  "fields": [
    {
      "key": "legacyStyle",
      "type": "string",
      "notices": [{ "kind": "deprecated", "message": "Use variant." }]
    }
  ]
}`;

/** Excerpt of a v11 specialization: children by layer and group (clause in `allowedChildren` and `groups`). */
const CHILDREN_EXCERPT = `{
  "formatVersion": 11,
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "allowedChildren": [{ "layer": "eventos" }],
          "fields": []
        },
        {
          "id": "card",
          "name": "Card",
          "allowedChildren": [{ "layer": "eventos", "groups": ["navegacao"] }, "submit"],
          "fields": []
        }
      ]
    },
    {
      "id": "eventos",
      "name": "Events",
      "color": "#E53935",
      "groups": [
        { "id": "navegacao", "name": "Navigation" },
        {
          "id": "dados",
          "name": "Data",
          "description": "Events that read or write data."
        }
      ],
      "annotationTypes": [
        {
          "id": "navigate",
          "name": "Navigate",
          "groups": ["navegacao"],
          "requiresOwner": true,
          "fields": [{ "key": "destino", "type": "string", "required": true }]
        },
        {
          "id": "back",
          "name": "Back",
          "groups": ["navegacao"],
          "requiresOwner": true,
          "fields": []
        },
        {
          "id": "submit",
          "name": "Submit",
          "groups": ["dados"],
          "requiresOwner": true,
          "fields": []
        }
      ]
    }
  ]
}`;

/** Excerpt of a v11 specialization: the roles (`childRoles`) of an owner. */
const ROLES_EXCERPT = `{
  "id": "button",
  "name": "Button",
  "allowedChildren": [{ "layer": "eventos" }],
  "childRolesLabel": "Trigger",
  "childRoles": [
    { "id": "click", "name": "Click" },
    { "id": "hold", "name": "Press", "description": "Long press on the button." }
  ],
  "fields": []
}`;

/** Excerpt of a v11 specialization: `docRepos` at the root and the type's `doc` as an object. */
const DOC_REPOS_EXCERPT = `{
  "docRepos": [
    {
      "id": "design-docs",
      "url": "https://gitlab.empresa.com/grupo/design-docs",
      "urlTemplate": "https://gitlab.empresa.com/grupo/design-docs/-/blob/main/{path}",
      "ref": "main"
    }
  ],
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "doc": { "repo": "design-docs", "path": "components/button.md" },
          "allowedChildren": [{ "layer": "eventos" }],
          "childRolesLabel": "Trigger",
          "childRoles": [
            { "id": "click", "name": "Click" },
            { "id": "hold", "name": "Press" }
          ],
          "fields": []
        }
      ]
    },
    {
      "id": "eventos",
      "name": "Events",
      "color": "#E53935",
      "groups": [{ "id": "navegacao", "name": "Navigation" }],
      "annotationTypes": [
        {
          "id": "navigate",
          "name": "Navigate",
          "groups": ["navegacao"],
          "requiresOwner": true,
          "fields": [{ "key": "destino", "type": "string", "required": true }]
        }
      ]
    }
  ]
}`;

/** Excerpt of a v7 specialization: the "floating that points" (floating table with a `ref` column). */
const POINTING_EXCERPT = `{
  "id": "tabela-eventos",
  "name": "Events table",
  "floating": true,
  "component": "components/tabela-eventos.json",
  "fields": [
    {
      "key": "eventos",
      "type": "table",
      "columns": [
        { "key": "evento", "type": "string" },
        { "key": "tela", "type": "ref", "accepts": { "tags": ["screen"] } }
      ]
    }
  ]
}`;

/** Excerpt of a v5 specialization: the platforms with `repo` and the `code` of a type. */
const CODE_EXCERPT = `{
  "format": "mapping-spec",
  "formatVersion": 5,
  "id": "sdui",
  "name": "SDUI",
  "version": 3,
  "platforms": [
    {
      "id": "android",
      "name": "Android",
      "language": "kotlin",
      "repo": {
        "url": "https://github.com/org/app-android",
        "urlTemplate": "https://github.com/org/app-android/blob/v3/{path}",
        "ref": "v3"
      }
    },
    {
      "id": "bff",
      "name": "BFF",
      "language": "kotlin",
      "repo": {
        "url": "https://github.com/org/bff",
        "urlTemplate": "https://github.com/org/bff/blob/v3/{path}",
        "ref": "v3"
      }
    }
  ],
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "fields": [
            {
              "key": "id",
              "type": "string",
              "required": true
            },
            {
              "key": "estilo",
              "type": "enum",
              "options": [
                "primary",
                "secondary"
              ],
              "default": "primary"
            }
          ],
          "code": {
            "android": {
              "symbol": "com.app.ds.DSButton",
              "path": "app/src/main/java/com/app/ds/DSButton.kt",
              "params": {
                "id": "testId",
                "estilo": "style"
              },
              "values": {
                "estilo": {
                  "primary": "ButtonStyle.Primary",
                  "secondary": "ButtonStyle.Secondary"
                }
              },
              "notes": "Call the DSButton composable; the id goes in testId."
            },
            "bff": {
              "symbol": "com.app.bff.sdui.button",
              "path": "src/main/kotlin/com/app/bff/sdui/Components.kt",
              "params": {
                "id": "id",
                "estilo": "variant"
              },
              "notes": "The function returns the component node in the screen JSON."
            }
          }
        }
      ]
    }
  ]
}`;

/** Excerpt of a v3 specialization: the origins (`sources`) of a type and its fields. */
const SOURCES_EXCERPT = `{
  "id": "button",
  "name": "Button",
  "sources": [{ "system": "design-tool", "id": "3f2a9c", "name": "DS/Button" }],
  "fields": [
    {
      "key": "estilo",
      "type": "enum",
      "options": ["primary", "secondary", "text"],
      "sources": [
        {
          "system": "design-tool",
          "name": "Style",
          "values": { "Primary": "primary", "Secondary": "secondary", "Text": "text" }
        }
      ]
    },
    {
      "key": "texto",
      "type": "string",
      "sources": [{ "system": "design-tool", "name": "Label" }]
    }
  ]
}`;

/** Excerpt of the executable origin declaration (`origins`, v4). */
const TOKENS_EXCERPT = `{
  "formatVersion": 15,
  "tokens": {
    "modes": ["light", "dark"],
    "values": {
      "primary": { "light": "#6750A4", "dark": "#D0BCFF" },
      "on-primary": { "light": "#FFFFFF", "dark": "#381E72" },
      "radius-md": 12,
      "space-4": 16,
      "font-sans": "Roboto, sans-serif"
    }
  }
}`;

/** Excerpt of the named values of `tokens` (`formatVersion` 23: axes, alias, composite, wrapper). */
const NAMED_VALUES_EXCERPT = `{
  "formatVersion": 23,
  "tokens": {
    "axes": { "theme": ["light", "dark"], "contrast": ["standard", "high"] },
    "values": {
      "blue-600": "#1A73E8",
      "blue-200": "#AECBFA",
      "ink": { "$axis": "theme", "light": "#1F1F1F", "dark": "#F2F2F2" },
      "primary": {
        "$axis": "theme",
        "light": { "$token": "blue-600" },
        "dark": { "$token": "blue-200" }
      },
      "primary-muted": { "$token": "primary", "alpha": 0.38 },
      "title": {
        "size": 22,
        "lineHeight": 28,
        "weight": 500,
        "family": { "$token": "font-sans" }
      },
      "heading": { "$token": "title.size" },
      "page-view": { "$value": "page_view", "$group": "events" }
    }
  }
}`;

/** Excerpt of the `suggestions` that read a group of tokens (`formatVersion` 23). */
const SUGGESTIONS_TOKENS_EXCERPT = `{
  "formatVersion": 23,
  "tokens": {
    "values": {
      "page-view": { "$value": "page_view", "$group": "events" },
      "click": { "$value": "click", "$group": "events" },
      "old-click": {
        "$value": "legacy_click",
        "$group": "events",
        "$notices": [{ "kind": "deprecated", "message": "use click" }]
      }
    }
  }
}`;

const SUGGESTIONS_FIELD_EXCERPT = `{
  "key": "name",
  "type": "string",
  "suggestions": [{ "$tokens": "events" }, "custom"]
}`;

/** A `number` field with common values (`formatVersion` 48). */
const SUGGESTIONS_NUMBER_EXCERPT = `{ "key": "size", "type": "number", "suggestions": [12, 14, 16, 20, 24] }`;

/** Excerpt of the completion rules (`formatVersion` 28). */
const COMPLETION_EXCERPT = `"completion": {
  "rules": [
    { "after": "\\\\sclass=\\"(?:[^\\"]*\\\\s)?(\\\\w*)", "items": [{ "$tokens": "css" }] },
    { "after": "<(?<tag>\\\\w+)[^>]*\\\\s(\\\\w*)", "itemsBy": "tag",
      "items": { "a": ["href", "target"], "*": ["class", "id"] }, "insert": "$item=\\"$0\\"" },
    { "after": "<(\\\\w*)", "items": ["div", "a", "span", "p"], "insert": "$item>$0</$item>" }
  ]
}`;

/** Excerpt of the `design` section at the root (`formatVersion` 29). */
const DESIGN_EXCERPT = `{
  "design": {
    "spacing": {
      "scale": { "$tokens": "space" },
      "screenMargin": {
        "by": "window",
        "values": {
          "compact": { "$token": "space-16" },
          "medium": { "$token": "space-16" },
          "expanded": { "$token": "space-24" }
        }
      }
    },
    "typography": { "roles": { "$tokens": "type" } },
    "actions": {
      "primary": [
        { "type": "button", "where": { "variant": "primary" } },
        { "type": "floating-action" }
      ]
    },
    "rules": [
      {
        "id": "lib.list-gap",
        "topic": "spacing",
        "text": "The members of a list are 8 apart and the sections around it are 24 apart.",
        "why": "The space inside a group stays smaller than the space between groups."
      },
      {
        "overrides": "typography.max-sizes",
        "params": { "max": 5 },
        "reason": "An overview screen adds a display size to the four of a regular screen."
      },
      {
        "overrides": "alignment.center-short-only",
        "off": true,
        "reason": "An empty state centers its whole block, whatever its length."
      }
    ]
  }
}`;

/** Excerpt of `topics` on a library document (`formatVersion` 29). */
const DOCUMENT_TOPICS_EXCERPT = `{
  "documents": [
    {
      "id": "conventions",
      "name": "Conventions",
      "doc": "guides/ui-conventions.md",
      "topics": ["spacing", "layout", "components"]
    },
    { "id": "content", "name": "Content", "doc": "guides/ui-content.md", "topics": ["content"] }
  ]
}`;

const ICONS_EXCERPT = `{
  "format": "mapping-icons",
  "formatVersion": 3,
  "viewBox": [24, 24],
  "icons": {
    "check": {
      "paths": [
        {
          "d": "M5 12l5 5L20 7",
          "stroke": true,
          "width": 2,
          "cap": "round",
          "join": "round"
        }
      ]
    },
    "arrow-forward": {
      "mirror": true,
      "paths": [{ "d": "M4 12h14m-6-6l6 6l-6 6", "stroke": true, "width": 2 }]
    },
    "dot": {
      "viewBox": [10, 10],
      "paths": [{ "d": "M5 1a4 4 0 1 0 0 8a4 4 0 1 0 0-8z", "fill": true }]
    },
    "ring": {
      "paths": [
        {
          "d": "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12z",
          "fillRule": "evenodd"
        }
      ]
    }
  }
}`;

const ORIGINS_EXCERPT = `{
  "origins": [
    {
      "system": "sdui",
      "node": { "type": "type", "props": "props", "children": "children" },
      "screen": {
        "id": { "path": "screen.id" },
        "width": { "path": "screen.device.width" },
        "height": { "path": "screen.device.height" },
        "background": {
          "path": "screen.background",
          "values": { "surface": "#FEF7FF" },
          "default": "#FFFFFF"
        },
        "roots": [
          { "path": "content" },
          { "path": "bottomBar", "anchor": "bottom" },
          {
            "path": "floating[*]",
            "anchor": { "path": "anchor" },
            "margin": { "path": "margin" }
          },
          { "path": "modal", "anchor": "bottom", "scrim": "sdui-scrim" }
        ]
      },
      "booleans": { "true": "yes", "false": "no" },
      "examples": [{ "name": "Settings", "file": "examples/settings.sdui.json" }]
    }
  ]
}`;

/** The tree of a library package (the specialization folder, v4). */
const PACKAGE_TREE = `sdui-backend/
  sdui-backend.spec.json       the specialization (formatVersion 9)
  components/sdui-button.json  one file per component (mapping-component)
  docs/sdui-button.md          the type's markdown document
  plugins/sdui.js              the plugin of a file format (fileFormats)
  examples/home.sdui.json      an example file of the format
  fonts/Roboto-Regular.woff2   the design fonts (optional)`;

/** Excerpt of the file formats (`fileFormats`, v20). */
const FILE_FORMATS_EXCERPT = `{
  "fileFormats": [
    {
      "id": "openapi",
      "name": "OpenAPI",
      "extension": "yaml",
      "plugin": "formats/openapi.js",
      "contract": 1,
      "scope": "project",
      "description": "Reads and writes the schemas of an OpenAPI document.",
      "examples": [
        {
          "name": "Pets",
          "file": "examples/pets.openapi.yaml",
          "input": "examples/pets.input.json"
        }
      ]
    }
  ]
}`;

/** Excerpt of the version contract (`migrations`, v4). */
const MIGRATIONS_EXCERPT = `{
  "migrations": [
    {
      "from": 1,
      "to": 2,
      "steps": [
        { "op": "rename-field", "type": "button", "from": "texto", "to": "label" },
        {
          "op": "map-values",
          "type": "button",
          "field": "variant",
          "values": { "primary": "filled" }
        },
        { "op": "fill-field", "type": "button", "field": "size", "default": "md" },
        { "op": "rename-type", "from": "chip", "to": "tag" },
        { "op": "remove-field", "type": "tag", "field": "legacy" },
        { "op": "remove-type", "type": "badge", "mode": "convert" }
      ]
    }
  ]
}`;

/** A complete v12 specialization: the role migration steps (`rename-role`, `remove-role`, `set-role`). */
const ROLES_MIGRATION_EXCERPT = `{
  "format": "mapping-spec",
  "formatVersion": 12,
  "id": "loja",
  "name": "Store",
  "version": 3,
  "layers": [
    {
      "id": "componentes",
      "name": "Components",
      "color": "#1E88E5",
      "annotationTypes": [
        {
          "id": "button",
          "name": "Button",
          "allowedChildren": [{ "layer": "eventos" }],
          "childRoles": [
            { "id": "click", "name": "Click" },
            { "id": "hold", "name": "Press" }
          ],
          "fields": []
        },
        {
          "id": "card",
          "name": "Card",
          "allowedChildren": [{ "layer": "eventos" }],
          "childRoles": [{ "id": "abrir", "name": "Open" }],
          "fields": []
        }
      ]
    },
    {
      "id": "eventos",
      "name": "Events",
      "color": "#43A047",
      "annotationTypes": [
        { "id": "navigate", "name": "Navigate", "requiresOwner": true, "fields": [] }
      ]
    }
  ],
  "migrations": [
    {
      "from": 2,
      "to": 3,
      "steps": [
        { "op": "rename-role", "type": "button", "from": "tap", "to": "click" },
        { "op": "remove-role", "type": "button", "role": "legado", "mode": "clear" },
        { "op": "set-role", "type": "card", "role": "abrir", "childType": "navigate" }
      ]
    }
  ]
}`;

/** One problem reported by the library validator. */
const ISSUE_EXCERPT = `{
  "file": "sdui-backend.spec.json",
  "path": "layers[0].annotationTypes[2].component",
  "message": "file not found: components/sdui-fab.json",
  "severity": "error"
}`;

/**
 * English → Portuguese for the sample text inside the excerpts above (names, descriptions, notes,
 * messages and tree comments). Entries match whole JSON strings (or a key with its value),
 * so ids, keys and option values never change.
 */
// portuguese-guard:begin pt-BR part of the bilingual module (decision 2 of #741): sample prose of the pt-BR page
const PT_BR_SAMPLE_TEXT: readonly (readonly [string, string])[] = [
  ['"Components"', '"Componentes"'],
  ['"Events"', '"Eventos"'],
  ['"Phone"', '"Celular"'],
  ['"label": "Text"', '"label": "Texto"'],
  ['"Note"', '"Nota"'],
  ['"Notes"', '"Notas"'],
  ['"Frame"', '"Moldura"'],
  ['"label": "Color"', '"label": "Cor"'],
  ['"Data"', '"Dados"'],
  ['"Navigation"', '"Navegação"'],
  ['"Click"', '"Clique"'],
  ['"Press"', '"Pressionar"'],
  ['"Events table"', '"Tabela de eventos"'],
  ['"Settings"', '"Configurações"'],
  ['"Open"', '"Abrir"'],
  ['"Store"', '"Loja"'],
  [
    '"The contract accepts avatarVariant; the BFF SDK does not have it yet."',
    '"O contrato aceita avatarVariant; o SDK do BFF ainda não tem."',
  ],
  ['"Long press on the button."', '"Toque longo no botão."'],
  ['"Events that read or write data."', '"Eventos que leem ou gravam dados."'],
  [
    '"The function returns the component node in the screen JSON."',
    '"A função devolve o nó do componente no JSON da tela."',
  ],
  [
    '"The function returns the event node in the screen JSON."',
    '"A função devolve o nó do evento no JSON da tela."',
  ],
  [
    '"Call the DSButton composable; the id goes in testId."',
    '"Chame o composable DSButton; o id vai em testId."',
  ],
  [
    '"file not found: components/sdui-fab.json"',
    '"arquivo não encontrado: components/sdui-fab.json"',
  ],
  ['"true": "yes", "false": "no"', '"true": "sim", "false": "não"'],
  ['the specialization (formatVersion 9)', 'a especialização (formatVersion 9)'],
  [
    'one file per component (mapping-component)',
    'um arquivo por componente (mapping-component)',
  ],
  ["the type's markdown document", 'o documento markdown do tipo'],
  [
    'an example screen of an external system',
    'uma tela de exemplo de um sistema externo',
  ],
  ['the design fonts (optional)', 'as fontes do desenho (opcional)'],
  ['"label": "Variant"', '"label": "Variante"'],
  ['"name": "Primary"', '"name": "Primário"'],
  ['"name": "Quiet"', '"name": "Discreto"'],
  ['The main action of a screen.', 'A ação principal de uma tela.'],
];

/** The excerpt for the pt-BR page: the same text with the sample prose in Portuguese. */
function inPtBR(code: string): string {
  return PT_BR_SAMPLE_TEXT.reduce((text, [en, pt]) => text.replaceAll(en, pt), code);
}

// portuguese-guard:end
const enUS: readonly HelpSection[] = [
  {
    id: 'concept',
    title: 'What a specialization is',
    blocks: [
      {
        kind: 'p',
        text: 'A specialization is a JSON file that defines required layers and the annotation types that can be created in them. E.g. SDUI brings the Components layer (Button, Input…) and the Events layer (onClick, onHold…). When you create a Button, its keys are already defined and you only fill in the values.',
      },
      {
        kind: 'list',
        items: [
          'A project can apply several specializations, at any time (Specializations button).',
          'A specialization never names another one. They are linked through strong references (ref type), which pick their targets by tags.',
          'Specialization layers only accept typed annotations, with no extra keys. Layers you create yourself stay free-form.',
          'The applied specialization is copied to specs/<id>.json inside the project, which stays self-contained.',
          'formatVersion 12 adds three role migration steps to migrations: rename-role, remove-role and set-role (sections "Version contract" and "Roles on the link (childRoles)"). Removing a role from childRoles is now a breaking change, and only a specialization that declares one of these steps goes up to 12. Versions 1 to 11 are still accepted.',
          'formatVersion 13 lets allowedChildren list types of the owner’s own layer: the { layer } clause of its own layer and the id of a type in the same layer, including the owner’s own type (section "Children by layer and group"). So an event can own other events, each child in the role it attaches in. Only a specialization that uses this goes up to 13; versions 1 to 12 are still accepted, and the own-layer clause in an earlier version is the usual error: children must be in another layer.',
          'formatVersion 14 lets the accepts of a ref field or column list whole annotations as targets, in accepts.annotations: type ids or { layer, groups } clauses of the same specialization, with the allowedChildren syntax (section "References and tags"). Only a specialization that uses this goes up to 14; versions 1 to 13 are still accepted, and the key in an earlier version is the error only allowed with formatVersion 14.',
          'formatVersion 15 adds four optional features: tokens at the root, the named design values, simple or per mode (section "Design tokens"); icons at the root, the package icon file (section "Icon set"); structural on the annotation type, the type that groups and does not draw (section "File format"); and kind in origins, which picks the tree (default) or measured origin (section "Sources (sources)"). Only a specialization that uses one of them goes up to 15; versions 1 to 14 are still accepted, and the key in an earlier version is the error only allowed with formatVersion 15.',
          'formatVersion 16 adds call factories, formats and parameter paths in the code of each platform and in each variants case: calls (the factory of a nested argument) and formats (the value template, like {value}.dp); the value of params can also be a path (colors.containerColor) or positional (#0) (section "Calls, formats and parameter paths"). It also added the signature sheet (signature, ignore, fieldModels), accepted from 16 to 44 and never read; from 45 it is an error. Only whoever uses calls, formats or a path or positional in params moves to 16; versions 1 to 15 stay accepted, and the key in an earlier version is the usual error only allowed with formatVersion 16.',
          'formatVersion 17 adds the named slots: slots on the type (id, name, description, accepts and max, one entry per slot of the component) and slots on the code of each platform and of each variants case (slot id → parameter name), which the signature sheet checks (section "Slots of the type (slots)"). Only whoever uses one of them moves to 17; versions 1 to 16 stay accepted, and the key in an earlier version is the usual error only allowed with formatVersion 17.',
          'formatVersion 18 adds accessibility: accessibility at the root (touchTarget, the minimum touch area in component units) and on the type (role, label, touchTarget and parts), which the audit reads to report the pending item accessible-label-missing and the warnings touch-target-small and touch-target-overlap (section "Accessibility (accessibility)"). Only whoever uses it moves to 18; versions 1 to 17 stay accepted, and the key in an earlier version is the usual error only allowed with formatVersion 18.',
          'formatVersion 19 adds the copy-field migration step: in migrations, it copies the value of a field (or of a table column) into another one, only on the annotations that match when, so a library update can split a field into two without losing values (section "Version contract"). from keeps its value, to is only filled when empty, and nothing is ever lost. It covers no break. Only a specialization that declares the step goes up to 19. Versions 1 to 18 are still accepted.',
          'formatVersion 20 adds the file formats: fileFormats at the root, the list of file formats that the specialization reads and writes, each one handled by a plugin, a .js file of the package (section "Library: the package"). It makes the specialization a package. The key is outside the version contract: adding, changing or removing a format needs no version raise and no migration. Before 20 it is the error only allowed with formatVersion 20, at fileFormats. Only a specialization that declares fileFormats goes up to 20. Versions 1 to 19 are still accepted, and origins stays as it was.',
          'formatVersion 21 adds container classes: containerClasses at the root (named sets of classes, computed from the container size or chosen per container), classes on a ready-made size (the choice the size carries) and appliesIn on the type (the classes the type is meant for), sections "Containers (ready-made sizes)" and "What the type applies to"; it also adds documents at the root (the general documents of the library: id, name and doc, a package .md or { repo, path } of docRepos), section "Library documents (formatVersion 21)"; and accessibility.variants on the type (an enum field of the type chooses the role and/or the label per option, like code.variants: a filter chip is a checkbox and an assist chip is a button; the audit, Incomplete, the Details and get_code_hints follow the case), section "Accessibility (accessibility)". Only a specialization that uses them goes up to 21; versions 1 to 20 are still accepted.',
          'formatVersion 22 makes sources plain data: the plugin of a file format (fileFormats) replaces origins. origins at the root and system with file on a type example are refused (only allowed up to formatVersion 21); path on a field or column source and slot and ignore on a type source are valid for any system, as data the plugins read (the core checks only the shape); a field or column source needs name or path; no system is executable. Only a specialization that declares formatVersion 22 gets these rules; versions 1 to 21 are still accepted unchanged.',
          'formatVersion 23 adds named values to tokens: axes (several independent mode axes), aliases ({ "$token": "name" }), composite values (an object of named fields), per-axis values ({ "$axis": "theme", … }) and the { "$value": … } wrapper with $description, $group and $notices; and, in suggestions, the { "$tokens": "<group>" } item that expands to the text values of a group of tokens (sections "Design tokens" and "Suggestions"). Only a specialization that declares formatVersion 23 gets these rules; versions 1 to 22 are still accepted unchanged, and a library of 15 to 22 moves to 23 without changes.',
          'formatVersion 24 adds codeOnly: true on a field (key of the type), a deliberately non-visual property (a mask or a keyboard type that only the code uses). The library validator does not warn that the drawing leaves it out (a field the drawing does not use) and warns if the drawing uses it. Versions 1 to 23 are still accepted unchanged; adding or removing codeOnly is additive in the version contract.',
          'formatVersion 25 adds decorative: true on the annotation type, whose instance is a decorative marking: it draws something in its own space (a frame, a bracket, a divider) and is a child like any marking, never a parent (section "Decorative type"). Versions 1 to 24 are still accepted unchanged; adding or removing decorative is additive in the version contract.',
          'formatVersion 26 adds except in a clause of a slot’s accepts: { "layer": "actions", "except": ["scroll"] } takes the types of the layer (or of its groups) minus the ones listed, so a slot can accept a whole layer except some types (section "Children by layer and group"). It changes only what the slot accepts: another item of the same accepts list can still name an excluded type, and allowedChildren and accepts.annotations still refuse the key. Versions 1 to 25 are still accepted unchanged; except is outside the version contract. A type can also declare fieldGroups, a field can cite one with group, and a field or a group can take visibleWhen: the three change only what the Details panel shows (section "File format"). Raising to 26 is only needed when a library declares them; they are outside the version contract.',
          'formatVersion 28 adds completion on a string field or column: rules that pick the suggestion list from the text before the cursor, with a pattern (a safe subset of regular expressions) whose last capture group is the typed prefix, an items list or a map of lists, and an insert template (section "Suggestions"). It never restricts the value. Versions 1 to 27 are still accepted unchanged; only a specialization that declares completion needs 28, and the key is outside the version contract.',
          'formatVersion 29 adds the design section at the root (the library’s design rules: spacing scale and screen margin, typography roles, primary actions and rules, own or changing a generic one with a reason) and topics on a library document (the design topics it covers), section "Library: the package". Both are kept as written and are outside the version contract. Versions 1 to 28 are still accepted unchanged; only a specialization that declares them needs 29, and an app or MCP from before 29 reads it as a newer version and does not apply it.',
          'formatVersion 30 adds usage on the annotation type: when to use it (when), when not (whenNot), the other names people ask for it by (aliases), its emphasis (emphasis) and the types it is confused with (related), section "What the type applies to". It is kept as written and is outside the version contract, and a type without it is never an error or a warning. Versions 1 to 29 are still accepted unchanged; only a specialization that declares it needs 30, and an app or MCP from before 30 reads it as a newer version and does not apply it.',
          'formatVersion 36 adds arrows on the annotation type: { line?: "solid" | "dashed", end?: "arrow" | "dot" | "none" } says how the arrows that leave or reach a marking of the type are drawn (a dashed body, a dot at the end or no head; section "Floating type"). Earlier versions are still accepted unchanged; only a specialization that declares arrows needs 36 (before it the error is only allowed with formatVersion 36, at the type path). It is drawing only: outside the version contract.',
          'formatVersion 38 adds the free section of the Catalog’s component page: notes on a type (a package .md), the notes id in catalogPage.sections and catalogPage.notesTitle (see Library: the package). Versions 1 to 37 are still accepted unchanged; only a specialization that declares one of them needs 38 (before it the error is only allowed with formatVersion 38, at that key), and the three are outside the version contract.',
          'formatVersion 39 adds the person field type and mentions: a top-level field of type "person" holds a person’s email address (a list of distinct emails with multiple: true), and a top-level string field may declare mentions: true so its text can carry mentions of people, written @[email]. Versions 1 to 38 are still accepted unchanged; only a specialization that declares one of them needs 39, and each key in an earlier version is the error only allowed with formatVersion 39, at the key. A new optional person field is additive; turning a field into person, or changing multiple, is a breaking field-type change; mentions is outside the version contract.',
          'formatVersion 48 adds suggestions on numbers: a number field, column or inner field of an object lists common values (section "Suggestions"). Versions 1 to 47 are still accepted unchanged; in an earlier version the key is the error only allowed with formatVersion 48. It is outside the version contract.',
          'formatVersion 45 removes the signature sheets: signature and ignore in a code entry or a variants case, fieldModels at the root and signature in a type source are the error only allowed up to formatVersion 44, at their path (ignore on a type source stays, data for the file-format plugins). Versions 16 to 44 still accept those keys, but nothing reads or checks a sheet any more. calls, formats and params by path or by position stay. It also adds null in a variants case: a params or slots entry with the value null removes the base entry of that key from the resolved code (null in the base, below 45, or for a key the base does not declare is an error at its path; only allowed with formatVersion 45, null only removes a key the base declares). Versions 1 to 44 are still accepted unchanged.',
          'formatVersion 40 adds the arrow look on a relation type: arrows is valid on a type that applies to arrows (arrow-only or both) and says how each arrow that carries an annotation of the type is drawn, and it gains start (the marker at the from end), the markers open-arrow, hollow-triangle, diamond and hollow-diamond, color (#RRGGBB or { "$token": "<name>" }, a color token of the specialization, read in the arrow’s drawing mode) and variants (an enum field of the type picks the look per annotation; section "Floating type"). It also adds inlineFormats at the root, the inline text formats of a library (see the section on inline text formats). Versions 1 to 39 are still accepted unchanged; each new key or value in an earlier version is the error only allowed with formatVersion 40, at its own path. It is drawing only: outside the version contract.',
          'formatVersion 37 adds the marking scope of a file format: scope "marking" on a fileFormats entry (next to project and container) makes the format export one marking and its descendants. The plugin gets format.scope "marking" and target { container, marking } (the ref of the marking and of its container; container is null for a marking on the canvas), and the input lists only that marking, its descendants, the annotations they hold and the arrows that start inside the subtree; the marking itself has parent null. Versions 1 to 36 are still accepted unchanged; before 37 scope "marking" is the error only allowed with formatVersion 37, at fileFormats[i].scope.',
          'formatVersion 35 adds the object field: type "object" with fields holds a nested object of inner fields (a composite or polymorphic property), at the top level, inside another object and as a table column, under one cap of 4 levels shared with tables (the top-level field is level 1). Versions 1 to 34 are still accepted unchanged; before 35 the error is only allowed with formatVersion 35, at its type. A fifth level is the error a field nests at most 4 levels of tables and objects; the top-level field is level 1.',
          'formatVersion 34 adds nested tables: a column of a table field may itself be type "table" (a list of row objects, with its own non-empty columns, unique keys, and rowLabel and tags as on a top-level table), up to 4 levels (the top-level table is level 1). Versions 1 to 33 are still accepted unchanged; before 34 the error is only allowed with formatVersion 34, at the column type. A fifth level is the error a table nests at most 4 levels; the top-level table is level 1.',
          'formatVersion 33 adds catalogPage at the root: which sections the Catalog’s component page shows, in what order, and which optional parts of its header show (see Library: the package). Versions 1 to 32 are still accepted unchanged; only a specialization that declares catalogPage needs 33 (before it the error is only allowed with formatVersion 33, at catalogPage), and the key is outside the version contract. An app or MCP from before 33 reads the file as a newer version and does not apply it.',
          'formatVersion 32 adds patterns at the root: the screen patterns of a library, each one a pattern file of the package with a name, when it fits, when it does not, the other names people ask for it by and the container classes it is meant for, section "Library: the package". It is kept as written and is outside the version contract, and a library without it is never an error or a warning. Versions 1 to 31 are still accepted unchanged; only a specialization that declares it needs 32, and an app or MCP from before 32 reads it as a newer version and does not apply it.',
          'formatVersion 31 adds the color and icon field types (a #RRGGBB text and the name of an icon of the library’s set), appearance on a field (true: linked in a style, false: copied) and styles on the annotation type (named example looks of the type), sections "File format" and "What the type applies to". appearance and styles are kept as written and are outside the version contract; changing a field to or from color or icon is a type change, a break like any other. Versions 1 to 30 are still accepted unchanged; only a specialization that uses any of them needs 31, and an app or MCP from before 31 reads it as a newer version and does not apply it.',
          'formatVersion 27 adds touchTarget.spacing, at the root and on the type: the WCAG 2.5.8 spacing opt-in. With spacing: true, an undersized visual touch target passes when a circle of the minimum’s side, centered on it, touches no neighbor (section "Accessibility (accessibility)"). spacing needs mode visual and a width equal to the height; false is the same as no key. Versions 1 to 26 are still accepted unchanged; only a specialization that declares spacing needs 27, and the key is outside the version contract.',
          'formatVersion 24 also adds the add-field migration step: a field that a library had removed and brings back (with a new meaning) is declared with remove-field in one migration and add-field in a later one, so each version is checked against its own fields. It covers no break and moves no value. Versions 1 to 23 are still accepted unchanged.',
          'formatVersion 4 adds the library: components that draw the types, documents, examples, fonts, executable origins and the version contract (sections "Library: the package", "Version contract" and "Library validation").',
          'formatVersion 5 is 4 plus repo on the platforms: the library repository on each platform, where the link and the revision of the file of each symbol come from (section "Platforms and code").',
          'formatVersion 6 is 5 plus containers: the ready-made sizes the New container dialog offers when the specialization is applied (section "Containers (ready-made sizes)"). The core only has Custom and Selection size; versions 1 to 5 are still accepted.',
          'formatVersion 7 is 6 plus floating on the annotation type (the type whose instance is a floating marking, a loose comment over the canvas: section "Floating type"), appliesTo on the type (what the annotation applies to: marking, arrow or both: section "What the type applies to") and ref as a column type of table (a list of references as data). Versions 1 to 6 are still accepted.',
          'formatVersion 8 adds `suggestions` to `string` fields and columns (vocabulary suggested while typing, without restricting the value) and `linkedRef` (links the text to a `ref` field/column of the same type/table: the suggestion list also shows the mapped targets that `ref` accepts).',
          'formatVersion 9 adds `variants` to the `code` entry: an enum field of the type picks the code variant (in Compose, `Button`, `OutlinedButton` or `TextButton`), which replaces symbol, path and notes and adds to params and values (section "Platforms and code"). Versions 1 to 8 are still accepted.',
          'formatVersion 10 adds `notices` to the type, the field and the table column: short notices (pending, deprecated, diverges, removed) that only inform and block nothing (section "Notices (notices)"). Versions 1 to 9 are still accepted.',
          'formatVersion 11 adds three optional features: allowedChildren with a { layer, groups } clause and the groups of the layer and of the type (section "Children by layer and group"); childRoles and childRolesLabel on the owner, the roles a child attaches to it in (section "Roles on the link (childRoles)"); and docRepos at the root with the type’s doc as a { repo, path } object, a document in an external repository (section "Document in an external repository (docRepos)"). Versions 1 to 10 are still accepted.',
        ],
      },
    ],
  },
  {
    id: 'format',
    title: 'File format',
    blocks: [
      {
        kind: 'p',
        text: 'At the root: format (always "mapping-spec"), formatVersion (1 to 48), id, name and version (integer ≥ 1) are required; description, platforms (with repo in version 5), containers (from version 6), containerClasses and documents (from version 21; topics on a document from version 29), design (from version 29), usage on a type (from version 30), styles on a type and appearance on a field (from version 31), patterns (from version 32), catalogPage (from version 33), nested tables (from version 34), inlineFormats (from version 40), object fields (from version 35), the marking scope of a file format (from version 37), notes on a type and notesTitle in catalogPage (from version 38), docRepos (from version 11) and, from version 4 on, fonts, origins and migrations are optional. Each layer has id (unique), name, color (#RRGGBB) and annotationTypes and, from version 11, optional groups.',
      },
      { kind: 'p', text: 'Annotation type (annotationTypes):' },
      {
        kind: 'terms',
        items: [
          {
            term: 'id',
            text: 'Required. Unique across the whole specialization.',
          },
          { term: 'name', text: 'Required. Display name (e.g. "Button").' },
          { term: 'description', text: 'Help text.' },
          {
            term: 'labelField',
            text: 'Key of a string field whose value is the instance label when the annotation name is empty.',
          },
          {
            term: 'requiresOwner',
            text: 'Defaults to false. The annotation must have exactly one owner.',
          },
          {
            term: 'allowedChildren',
            text: 'The types that can be linked to this one: type ids and, from formatVersion 11, { layer, groups } clauses (section "Children by layer and group").',
          },
          {
            term: 'groups',
            text: 'Optional (formatVersion 11). Ids of the groups of the type’s own layer it belongs to (section "Children by layer and group").',
          },
          {
            term: 'childRoles',
            text: 'Optional (formatVersion 11). The roles a child attaches to this type in (section "Roles on the link (childRoles)").',
          },
          {
            term: 'childRolesLabel',
            text: 'Optional (formatVersion 11). The name of the role selector, with childRoles; without it, "Role".',
          },
          { term: 'fields', text: 'Required. List of fields (may be empty).' },
          {
            term: 'code',
            text: 'Optional (formatVersion 2). How to create an instance of the type on each declared platform.',
          },
          {
            term: 'component',
            text: 'Optional (formatVersion 4). Path of the .json component file that draws the type.',
          },
          {
            term: 'doc',
            text: 'Optional (formatVersion 4). Path of the type’s .md document; in formatVersion 11, also { repo, path }, a document in an external repository (section "Document in an external repository (docRepos)").',
          },
          {
            term: 'examples',
            text: 'Optional (formatVersion 4). Named examples: values of the type’s fields or the JSON of an external system.',
          },
          {
            term: 'floating',
            text: 'Optional (formatVersion 7). Defaults to false. The instance is a floating marking (section "Floating type").',
          },
          {
            term: 'fieldGroups',
            text: 'Optional (formatVersion 26). Named groups that fold the type’s fields in the Details panel: [{ id, name, description?, visibleWhen? }], id [a-z0-9-]+ and unique in the type.',
          },
          {
            term: 'arrows',
            text: 'Optional (formatVersion 36; on a type that applies to arrows, 40). { line?, start?, end?, color?, variants? }: how the arrows that touch the type’s markings, or that carry its annotation, are drawn (section "Floating type").',
          },
          {
            term: 'decorative',
            text: 'Optional (formatVersion 25). Defaults to false. The instance is a decorative marking: a child like any marking, never a parent (section "Decorative type"). Not together with floating or structural, and not on an arrow-only type.',
          },
          {
            term: 'appliesTo',
            text: 'Optional (formatVersion 7). List of "marking" and/or "arrow"; defaults to ["marking"]. Says what the annotation applies to (section "What the type applies to").',
          },
          {
            term: 'structural',
            text: 'Optional (formatVersion 15). Defaults to false. true: the type groups and does not draw (no component); the marking does not show the name and the outline only appears on hover or when selected.',
          },
        ],
      },
      { kind: 'p', text: 'Field (fields):' },
      {
        kind: 'terms',
        items: [
          {
            term: 'key',
            text: 'Required. Key written to the JSON: [A-Za-z0-9_], must not start with _ (reserved). Unique in the type.',
          },
          { term: 'label', text: 'Display label (may have accents). Defaults to key.' },
          {
            term: 'type',
            text: 'Required: string, number, date, enum, person (from formatVersion 39), table, object (from formatVersion 35) or ref.',
          },
          {
            term: 'required',
            text: 'Defaults to false. Empty is allowed on save, but the annotation becomes incomplete.',
          },
          {
            term: 'default',
            text: 'Initial value, valid for the type. Does not exist for table or ref.',
          },
          { term: 'options', text: 'enum only: non-empty list of unique strings.' },
          {
            term: 'mentions',
            text: 'string only, top-level fields only. From formatVersion 39. true or false (default false): the text can carry mentions of people, written @[email]. On a table column, another field type or an earlier version it is an error. Outside the version contract.',
          },
          {
            term: 'multiple',
            text: 'person only. From formatVersion 39. true: the value is a list of distinct emails instead of one email. Changing it between versions is a breaking field-type change.',
          },
          {
            term: 'columns',
            text: 'table only: simple fields (string, number, date or enum) and, from formatVersion 7 on, ref (with accepts, like a ref field; the cell is a reference and draws no arrow). From formatVersion 34 a column may itself be a table, up to 4 levels.',
          },
          {
            term: 'fields',
            text: 'object only (from formatVersion 35): the inner fields of the object, non-empty, with unique keys; an inner field follows the rules of its type and takes visibleWhen among its siblings of the same object (required with visibleWhen means required only while visible). The object refuses required, default, options, accepts, tags and rowLabel; an inner field refuses group, codeOnly and appearance (only valid on a top-level field). Objects and tables nest at most 4 levels together.',
          },
          {
            term: 'tags',
            text: 'Tags ([a-z0-9-]+) that make the field a reference target. In a table, each row becomes a target.',
          },
          {
            term: 'rowLabel',
            text: 'Required on a table with tags: the string column that names each row.',
          },
          {
            term: 'accepts',
            text: 'ref only: { "tags": [...], "free": true|false, "annotations": [...] }. Needs at least one tag, free: true or annotations (from formatVersion 14).',
          },
          { term: 'description', text: 'Help text shown in the editor.' },
          {
            term: 'appearance',
            text: 'Optional (from formatVersion 31), top-level fields only: true marks the field as linked in a style, false as copied. Without it the type decides: enum, number, color and icon are linked; string, date and table are copied; a ref never goes into a style. On a ref field and on a table column it is an error.',
          },
          {
            term: 'codeOnly',
            text: 'Optional (from formatVersion 24), top-level fields only: true marks a deliberately non-visual property. The library validator does not warn that the drawing leaves it out and warns if the drawing uses it. false is the same as no key. On a table column it is an error.',
          },
          {
            term: 'group',
            text: 'Optional (from formatVersion 26), top-level fields only: the id of one of the type’s fieldGroups; the field is shown inside that group. On a table column the error is only valid on a field.',
          },
          {
            term: 'visibleWhen',
            text: 'Optional (from formatVersion 26), top-level fields only: { "<key>": value | [values] }, non-empty; the field is shown only when the condition holds. Not together with required: true. On a table column the error is only valid on a field.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'Field groups and conditional display (formatVersion 26): fieldGroups on the type, group on a top-level field and visibleWhen on a top-level field or on a group change only what the Details panel shows. Each visibleWhen key is a top-level enum, string or number field of the same type, never the field itself, and a group’s condition cannot cite a field of that group; a list means any of its values and several keys mean all of them. The condition reads the stored value (an absent or null value reads the field’s default; with no default it matches nothing) and never the visibility of the other field, so a cascade lists every key that matters. A field inside a group with a condition is shown only when both hold. required: true on a hidden field is an error, because hiding never makes an annotation incomplete. A hidden field keeps its data in the annotation and in mapping.json; validation, pending items, the MCP reads, get_code_hints, the drawing and the viewer ignore the three keys. A group is a collapsible subheading at the position of its first field and a group with every field hidden is left out. Fields whose conditions lead back to each other are all shown when all of them would be hidden, and the validation warns condition-cycle. From formatVersion 41 a visibleWhen of a top-level field or of a group also takes $any (a non-empty list of conditions, any of which holds; an item is a condition like the others and holds no $any of its own) and $style (true holds when the annotation has a project style, false when it has none); neither is valid in the visibleWhen of an inner field of an object, and below formatVersion 41 each is only allowed with formatVersion 41 at its own path.',
      },
      {
        kind: 'p',
        text: 'Appearance (formatVersion 31): a project can keep named styles of a type, a set of values of the fields that make up its look. appearance on a top-level field says whether the field is linked in a style (a later change to the style reaches every instance that uses it) or copied (the instance gets the value once). It is an error on a ref field and on a table column, and a table marked true is linked whole. The color field holds #RRGGBB text; the icon field holds the name of an icon of the library’s set (or <pack>:<name> for a project pack, later), and its default can only be a library name.',
      },
      { kind: 'code', code: APPEARANCE_EXCERPT },
    ],
  },
  {
    id: 'values',
    title: 'Value types',
    blocks: [
      {
        kind: 'terms',
        items: [
          {
            term: 'string',
            text: 'Text. From formatVersion 41 a top-level string field may carry placeholder, the hint shown while the field is empty (not empty text; on a table column or an inner field of an object the error is only valid on a top-level field, on another type only valid on a string field).',
          },
          { term: 'number', text: 'Number, integer or decimal.' },
          { term: 'date', text: 'ISO date YYYY-MM-DD.' },
          {
            term: 'color',
            text: 'From formatVersion 31. Text #RRGGBB (the editor writes upper case). Takes a default and is also valid as a table column type. From formatVersion 41 swatches lists the palette the picker offers first: 1 to 24 distinct #RRGGBB colors, only on a color field or column.',
          },
          {
            term: 'icon',
            text: 'From formatVersion 31. The name of an icon of the library’s set, or <pack>:<name> for a project pack. Its default can only be a library name; also valid as a table column type. A name that exists nowhere draws the placeholder with the unknown icon warning.',
          },
          {
            term: 'person',
            text: 'From formatVersion 39. A person’s email address: something@something, with no space, no second @ and no bracket, stored as written and compared normalized. With multiple: true, a list of such emails with no two equal after normalizing. Empty is null, "" or []. The address does not have to be among the project’s people. Top-level fields only; no default, suggestions, completion, linkedRef, mentions or tags.',
          },
          {
            term: 'enum',
            text: 'One of the options. Booleans are enums (e.g. ["yes", "no"]).',
          },
          {
            term: 'table',
            text: 'List of rows; each row has the keys of the columns plus an internal _id.',
          },
          {
            term: 'ref',
            text: 'Strong reference to a tuple of another annotation. The field value is the reference.',
          },
        ],
      },
    ],
  },
  {
    id: 'suggestions',
    title: 'Suggestions',
    blocks: [
      {
        kind: 'p',
        text: 'formatVersion 8 lets a string field (or a string column of a table) offer a suggested vocabulary with suggestions: while typing, the person sees the suggestions that match the word under the cursor. suggestions does not restrict the value: any text is still accepted. For a closed set of values use enum.',
      },
      { kind: 'code', code: SUGGESTIONS_FIELD_EXCERPT },
      {
        kind: 'p',
        text: 'From formatVersion 23 an item of suggestions may be { "$tokens": "<group>" }: it expands, when the specialization is parsed, to the text values of the tokens of that group ($group of the wrapper, section "Design tokens"), in file order.',
      },
      { kind: 'code', code: SUGGESTIONS_TOKENS_EXCERPT },
      {
        kind: 'p',
        text: 'From formatVersion 48 a number field, a number column of a table (at any level) and a number inner field of an object take suggestions too: 1 to 200 finite, distinct numbers, offered in the order written. Any other item is an error at the item, the list never restricts the value and it is outside the version contract.',
      },
      { kind: 'code', code: SUGGESTIONS_NUMBER_EXCERPT },
      {
        kind: 'p',
        text: 'formatVersion 28 adds completion for structured open text (HTML, an expression), where the right list depends on what comes before the word: after < the tags, after <a the attributes of a, after class=" the classes. completion is { "rules": [...] }: the rules are tried in order and the first whose after pattern matches the text before the cursor gives the list; the last capture group of the pattern is the typed prefix. It does not restrict the value.',
      },
      { kind: 'code', code: COMPLETION_EXCERPT },
      {
        kind: 'list',
        items: [
          'after: 1 to 200 characters, a subset of JavaScript regular expressions with the u flag (groups, classes, quantifiers up to 100, ^ $ \\b \\B); no backreference, lookahead, lookbehind or flags. It needs a capture group. It sees the last 500 UTF-16 units before the cursor and the match must end at the cursor. The matcher is linear, so no pattern can slow the editor down.',
          'items: a list (texts and { "$tokens": "<group>" } items, under the rules of suggestions) or a map of lists chosen by itemsBy, the name of a named group of after: the group value picks the key by exact text, the * key is the generic list and comes after the key list (repeats dropped).',
          'insert: the template of a pick, $item by default; $0 is where the cursor ends (at most once) and $$ is a literal $. No line break. Typing <d and picking div with "$item>$0</$item>" writes <div></div> with the cursor after <div>.',
          'With suggestions or linkedRef together: while a rule matches the list comes only from it; when none matches the field behaves as before. The errors are the ones of the section "Validation rules". completion is outside the version contract.',
        ],
      },
      {
        kind: 'list',
        items: [
          'suggestions of a string: a non-empty list, up to 200 items, of unique, non-empty texts without spaces at the ends (a number takes its own list of numbers, formatVersion 48).',
          'The expansion leaves out the tokens with a deprecated or removed notice, drops repeated texts (the first wins) and applies the 200 limit after expanding. The parsed specialization carries the plain list of texts; the file keeps the item.',
          'Errors at the item path: only allowed with formatVersion 23, no token in group "x" and the token "<name>" of group "x" is not fixed text (a number, a composite or a value that varies by axis).',
          'The $tokens item and the tokens it reads are outside the version contract.',
        ],
      },
    ],
  },
  {
    id: 'relations',
    title: 'Relations between annotations',
    blocks: [
      { kind: 'p', text: 'They always hold within the same specialization.' },
      {
        kind: 'list',
        items: [
          'allowedChildren: types that can be linked to this one (e.g. a Button accepts onClick and onHold). An owner can have many children, even of the same type. Children live in another layer (from formatVersion 13, also in the owner’s own layer when the specialization declares it). From formatVersion 11, an item can also be a clause that covers a layer or its groups (section "Children by layer and group").',
          'requiresOwner: true: the annotation needs exactly one owner, of a type that lists it in allowedChildren (by id or through the clause that covers it). E.g. an event without a component makes no sense.',
          'childRoles (formatVersion 11): when the same child type attaches to different points of the owner, the point is a role on the link (section "Roles on the link (childRoles)").',
          'The owner’s editor shows "+ child" buttons (e.g. "+ onClick") that create the annotation already linked.',
        ],
      },
    ],
  },
  {
    id: 'children',
    title: 'Children by layer and group',
    blocks: [
      {
        kind: 'p',
        text: 'Until formatVersion 10, allowedChildren lists the children one by one, by id. formatVersion 11 lets an item be a clause { "layer": "<layer id>", "groups": ["<id>", …] } (groups is optional) and lets the layer declare groups (groups) its types belong to. An owner then accepts a whole layer, or only some of its groups, without repeating the ids and without editing every owner when the layer gains a type.',
      },
      { kind: 'code', code: CHILDREN_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'layer',
            text: 'Required in the clause. The id of a layer of the specialization, which cannot be the owner’s own before formatVersion 13 (children must be in another layer); from 13 it can. Without groups, it covers every type of the layer.',
          },
          {
            term: 'groups',
            text: 'In the clause: optional and non-empty; covers the types of the layer that are in any of the groups, and each group must exist in the clause’s layer. On the layer: a list of { id, name, description? }, with a non-empty id unique in the layer and a non-empty name; the order is the order of the headings. On the type: a non-empty list, without repetition, of groups of its own layer.',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'An owner’s set of children is the union of the allowedChildren items, in their order; inside a clause, the types come in the layer’s order; a repeated type stays in the first position. The clause only has layer and groups: any other property is an error.',
          'A type without groups only enters through a whole-layer clause or its own id. requiresOwner is checked against the resolved set: the type must be in the set of some owner, by id, by layer or by group.',
          'Warnings, which block nothing: allowedChildren with 20 ids or more in text (a clause covers the layer or the groups; 19 does not warn) and a declared group no type uses.',
          'Outside the version contract: adding, changing or removing groups, or replacing a list of ids with a clause, is compatible and never asks for a migration.',
          'In a slot’s accepts (formatVersion 26) the clause also takes except, a non-empty list of unique ids of types that the clause covers: { "layer": "actions", "except": ["scroll"] } takes the layer minus those types, item by item (another item of the same list can still name one of them). Use it when a slot takes a whole layer except the type itself or a few others. Only a slot’s accepts takes it, and it checks the direct child only.',
          'In the same layer (formatVersion 13): the { layer } clause of its own layer and the id of a type in the same layer, including the owner’s own type, are valid in allowedChildren. Only a typed annotation links this way, and a cycle is still barred: an annotation is never its own owner or an ancestor’s. Before 13, the owner’s own layer is the usual error.',
        ],
      },
    ],
  },
  {
    id: 'roles',
    title: 'Roles on the link (childRoles)',
    blocks: [
      {
        kind: 'p',
        text: 'An owner sometimes links the same child type at different points of itself: the Button has a click event and a hold event, and both are a navigate. If the child needs to say at which point of the owner it attaches, that is a role, not a field of the child nor a type id. formatVersion 11 declares the roles on the owner, with childRoles, and a name for the selector, with childRolesLabel.',
      },
      { kind: 'code', code: ROLES_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'childRoles',
            text: 'Non-empty list of { id, name, description? }, with a non-empty id unique in the type and a non-empty name. The role belongs to the link, not to the child: the same child type can occupy different roles in the same owner. Only valid on a type with allowedChildren.',
          },
          {
            term: 'childRolesLabel',
            text: 'Non-empty text: the name the app gives the role selector (e.g. "Trigger"). Only valid with childRoles. Without it, the app uses "Role".',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'In the version contract (from formatVersion 12): the role id is data the annotations store (parentRole). Removing a role from a type, or giving childRoles to a type that had none, is breaking and needs a rename-role, remove-role or set-role step in migrations; adding a role to a type that already had roles is additive. The role name and description, the order of childRoles and childRolesLabel stay outside the contract.',
          'Before version 11 the error is only allowed with formatVersion 11, at the exact path. The role migration steps belong to formatVersion 12.',
        ],
      },
    ],
  },
  {
    id: 'docrepos',
    title: 'Document in an external repository (docRepos)',
    blocks: [
      {
        kind: 'p',
        text: 'Until formatVersion 10, a type’s doc is a .md file inside the package. When the component documentation lives in the design system or contract repository, formatVersion 11 declares the document repositories at the root (docRepos) and lets the type’s doc point to a file in one of them, without copying it into the package.',
      },
      { kind: 'code', code: DOC_REPOS_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'docRepos',
            text: 'At the root: a list of { id, url, urlTemplate?, ref? } with the same rules as a platform repo (url http(s):// without spaces; urlTemplate with {path}; ref informative). The id follows [a-z0-9-]+ and is unique in the list.',
          },
          {
            term: 'doc',
            text: 'As text, it is the package .md file (as since formatVersion 4); as an object { repo, path }, it is a file of the repository declared in docRepos.',
          },
          { term: 'repo', text: 'The id of a repository declared in docRepos.' },
          {
            term: 'path',
            text: 'Relative to the repository root, with /, without ., .. or a leading / (like the path of code); ends in .md and has no #.',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'The package does not carry the document: the doc object does not count as a cited package file, so a specialization whose only cited files are external documents is valid as a standalone file, and package validation does not check the external document.',
          'Outside the version contract: adding, changing or removing docRepos, or switching the doc between text and object, is compatible and never asks for a migration. Warning, which blocks nothing: a docRepos repository no doc uses.',
          'Before version 11 the error is only allowed with formatVersion 11, at the exact path.',
        ],
      },
    ],
  },
  {
    id: 'refs',
    title: 'References and tags',
    blocks: [
      { kind: 'p', text: 'A ref field points to a target. Valid targets are:' },
      {
        kind: 'list',
        items: [
          'tuples of free-form annotations, if accepts.free is true;',
          'fields of typed annotations (from any applied specialization) whose tags contain one of the accepts.tags. In a table with tags, each row is a target, named by the rowLabel column;',
          'the whole annotation of one of the types in accepts.annotations (formatVersion 14): type ids or { layer, groups } clauses of the same specialization, as in allowedChildren. With annotations, the ref points to the annotation, not to a field of it.',
        ],
      },
      {
        kind: 'p',
        text: 'The target can be in any marking and image of the project. References are by id: they survive renaming the tuple key. If the target is deleted, the reference becomes broken and the annotation shows as incomplete; undo restores everything.',
      },
      {
        kind: 'p',
        text: 'Recommended tags (reuse them in new specializations):',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'data-field',
            text: 'Attribute of a data model (class, entity, DTO).',
          },
        ],
      },
    ],
  },
  {
    id: 'code',
    title: 'Platforms and code',
    blocks: [
      {
        kind: 'p',
        text: 'The code of a type says how to create an instance of it on each platform: symbol is what you call, path is the file that defines it, params and values say how to pass the fields, notes guides. The agent reads the file to learn the signature and writes the call in the solution. The mapping stores nothing about the solution: it does not know where it is or what was written in it, and code is not the code generated for an annotation.',
      },
      {
        kind: 'p',
        text: 'A platform is a code target where the agent writes the solution: the Android app, the iOS app, the BFF that generates the JSON of an SDUI screen. formatVersion 2 declares the platforms and the code of the types; 5 adds repo, the library repository on that platform. formatVersion 1 is still valid (it is version 2 without platforms and without code).',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'platforms',
            text: 'At the root, optional. List of { id, name, language, repo? }: the code targets where the agent writes the solution. id in the [a-z0-9-]+ format and unique; name is displayed; language is informational (it tells the agent which language to write the call in).',
          },
          {
            term: 'repo',
            text: 'On each platform, optional, formatVersion 5 only: { url, urlTemplate?, ref? }, the library repository on that platform, where the files cited in path live. Without it, the agent only reaches the file through the local clone the project reports.',
          },
          {
            term: 'code',
            text: 'On each annotation type, optional, by declared platform id: how to create an instance of the type on each one, with the properties below.',
          },
          {
            term: 'symbol',
            text: 'Required in each code entry: what you call to create an instance of the type on that platform (a composable, a view, a class, the BFF function that generates the component JSON). The agent writes the call to that symbol.',
          },
          {
            term: 'path',
            text: 'Optional in each code entry: the file that defines the symbol, relative to the platform repo root (with /, no ., .. or drive letter) and without a line. The agent reads it to learn the signature before writing the call, and the app shows a "Definition" line in the Details.',
          },
          {
            term: 'params',
            text: 'The name each type field is passed with in the call: field key → parameter name. Fields outside params are not passed.',
          },
          {
            term: 'values',
            text: 'How each enum value is written in the code: enum field → (value in the mapping → text in the code). A value without a translation is passed as is.',
          },
          {
            term: 'notes',
            text: 'Free-form guidance for the agent writing the call: what to pass besides the fields, order, caveats.',
          },
          {
            term: 'variants',
            text: 'Optional (formatVersion 9). An enum field of the type picks the code variant: { field, cases }. Each value of the field (one of its options) has a case that replaces symbol, path and notes and adds to the base params and values (from formatVersion 45 a params or slots entry with the value null removes the base entry of that key); one level only, and a case cannot be empty. The annotation is read through the code already resolved for its value.',
          },
        ],
      },
      { kind: 'p', text: 'The repo of a platform has three properties:' },
      {
        kind: 'terms',
        items: [
          {
            term: 'url',
            text: 'Required. Address of the library repository on that platform (http:// or https://, no spaces).',
          },
          {
            term: 'urlTemplate',
            text: 'Optional. Template of the address of a file, with {path} (e.g. https://github.com/org/app-android/blob/v3/{path}). It works with GitHub, GitLab, Bitbucket or an internal server. Without it, the app and the MCP server do not build a link.',
          },
          {
            term: 'ref',
            text: 'Optional, non-empty text. The revision (tag, branch or commit) of the library that the code corresponds to. It is informational: it shows in the app and in the MCP server, but is not part of the link.',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'How the agent reaches the file: through the urlTemplate of the platform repo, in the specialization that owns the type, with {path} replaced by the path (the app shows this link in the "Definition" line right after the specialization is applied); or through the local clone, which the project can report in Settings › Repositories › Code (platformRepos[platform].localPath, a local overlay: the local path of the file is the localPath plus the path).',
          'Platforms with the same id in different specializations are the same code target. Each specialization declares the repo of its own library, and they may differ: the link of a type uses the repo of its specialization.',
          'code only works in specializations that declare platforms; the ids it cites must exist in platforms, and the keys of params and values must be fields of the type.',
          'variants only from formatVersion 9 (before it the error is only allowed with formatVersion 9, at code.<platform>.variants); field is the key of an enum field of the type; cases is not empty, with keys in the field options and non-empty cases; the params and values of the cases follow the rules of the base ones.',
          'A platform where some type has a path and that does not declare repo produces a specialization warning (path-without-repo), not an error: the file is cited, but the agent does not know which repository to look in.',
        ],
      },
      { kind: 'code', code: CODE_EXCERPT },
      {
        kind: 'list',
        items: [
          'android.symbol is the composable you call to create a Button; android.path is the file that defines it, and the agent reads it to see the signature before writing the call.',
          'bff is a platform like the others: its symbol is the Kotlin function that generates the Button JSON node (com.app.bff.sdui.button), with its file in path, not the node name ("button") that appears in the JSON.',
          'params gives the parameter name that receives each field (estilo goes in style on Android and in variant on the BFF); values says how the primary value is written on Android (ButtonStyle.Primary).',
        ],
      },
    ],
  },
  {
    id: 'containers',
    title: 'Containers (ready-made sizes)',
    blocks: [
      {
        kind: 'p',
        text: 'formatVersion 6 lets the specialization offer ready-made container sizes: the top-level object of the canvas (an app screen, a panel, a card) created without a file, with just a size and a background color. In the New container dialog, the Preset size list has Custom and Selection size (from the core; the second is the rectangle of the selected marking and is disabled with no selection) and, below them, the containers of each applied specialization, grouped by its name. Device sizes (phone, tablet, desktop) come from the specialization, not from the core.',
      },
      { kind: 'code', code: CONTAINERS_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'containers',
            text: 'At the root, optional, formatVersion 6 only. The list of ready-made sizes. Choosing one fills in the dialog width, height and background color, which the person can still edit. The agent reads it in get_specialization and uses it in add_container.',
          },
          {
            term: 'id',
            text: 'Required. In the [a-z0-9-]+ format and unique in the specialization.',
          },
          {
            term: 'name',
            text: 'Required, non-empty. It is the text of the option in the list.',
          },
          {
            term: 'width',
            text: 'Required. Width in pixels, an integer from 1 to 20000.',
          },
          {
            term: 'height',
            text: 'Required. Height in pixels, an integer from 1 to 20000.',
          },
          {
            term: 'background',
            text: 'Optional. A #RRGGBB color or, from formatVersion 23, { "$token": "name" }: a color token of the same specialization (the name only, no alpha or over). The token is read in the container\'s selection (its axes over the project\'s), a color with alpha is composited over white, and a token that does not exist or is not a color is an error at containers[n].background. Without it the container is born white (#FFFFFF).',
          },
        ],
      },
      {
        kind: 'p',
        text: 'formatVersion 21 adds container classes: named sets of classes that the library declares at the root and that a type can be restricted to (appliesIn, section "What the type applies to"). A set with by (width or height) is computed from the container size in units, which is its size in pixels divided by its density: every class but the last has below, increasing along the list, and the class is the first whose below is greater than the size, otherwise the last (a container 1080 px wide at density 3 is 360 units wide: compact, below 600). A set without by is chosen per container, and a ready-made size can carry the choice. The library names the sets and the classes: the format knows no breakpoint and no platform. The keys are outside the version contract.',
      },
      { kind: 'code', code: CONTAINER_CLASSES_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'containerClasses',
            text: 'At the root, optional, formatVersion 21 only. A list of sets { id, name, by?, classes }. The id is in the [a-z0-9-]+ format and unique; width and height are reserved (they are read by $container.width and $container.height). by is "width" or "height": with it the set is computed from the container size; without it, it is chosen per container. classes is a non-empty list of { id, name, below? } with the id unique in the set; in a computed set every class but the last has below (a number above 0, in units, increasing along the list) and the last has none; in a chosen set below is an error.',
          },
          {
            term: 'classes',
            text: 'On a ready-made size, optional, formatVersion 21 only. The choice the size carries: set id to class id, only for chosen sets of this specialization. A set that does not exist, a computed set or a class the set does not declare is an error, at containers[n].classes.<set>.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'Version 5 is still accepted: a specialization without containers only shows Custom and Selection size in the list. The list is outside the version contract: adding, changing or removing sizes is never a break and needs no migration. The repository’s material3-compose library brings Phone 360 × 800, Large phone 412 × 915, Tablet 800 × 1280 and Desktop 1440 × 900.',
      },
    ],
  },
  {
    id: 'floating',
    title: 'Floating type',
    blocks: [
      {
        kind: 'p',
        text: 'formatVersion 7 lets an annotation type be floating (floating: true). The instance of a floating type is a floating marking: a loose comment, like a sticky note, that lives only on the canvas and stays out of containment in both directions: it is never a child of a container or of a marking and never a parent. It is drawn above everything, even over photos with Show components over photos turned off, and dragging it moves only it. Add (the Palette button) always creates it on the canvas, at the center of the view; dragging from the Palette drops it where it lands. The relation with a screen or an element is an arrow, not containment.',
      },
      {
        kind: 'p',
        text: 'Use floating only for what is a comment or loose annotation that does not belong to a screen (a note, a message, a business rule); never for interface components.',
      },
      { kind: 'code', code: FLOATING_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'floating',
            text: 'Boolean, optional; defaults to false. From formatVersion 7 on only: in an earlier version the error is only allowed with formatVersion 7, at the type path.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'formatVersion 36 lets an annotation type say how the arrows that touch its markings are drawn, with arrows on the type; from formatVersion 40 it is also valid on a type that applies to arrows, as the look of each arrow that carries an annotation of the type: line is solid (today’s look) or dashed; start (the from end, default none) and end (the to end, default arrow) are none, arrow, open-arrow, hollow-triangle, diamond, hollow-diamond or dot; color is #RRGGBB or { "$token": "<name>" }, a color token of the specialization read in the arrow’s drawing mode (the container’s when both ends are in it, the project’s otherwise); variants is { field, cases }, where field is a top-level enum field of the type and each case replaces line, start, end or color (the annotation’s value picks the case, else the field’s default, else the base). A missing key keeps today’s value, and at least one key is needed. The first source that declares arrows decides, whole: the arrow’s own annotations in project order, then its from marking’s, then its to marking’s; otherwise today’s look. Dashed draws 6 screen pixels on and 4 off. It is an error below formatVersion 36 on a marking type and below 40 on an arrow type (only allowed with formatVersion 36 or 40, at the key). The label of an arrow is its own name. It is drawing only, outside the version contract.',
      },
      { kind: 'code', code: ARROWS_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'arrows',
            text: 'Optional (formatVersion 36; 40 on a type that applies to arrows). Object with line ("solid" or "dashed"), start and end ("none", "arrow", "open-arrow", "hollow-triangle", "diamond", "hollow-diamond" or "dot"; start, the markers past arrow, dot and none, color and variants are formatVersion 40), color ("#RRGGBB" or { "$token": "<name>" }, a color token) and variants ({ field, cases }: a top-level enum field of the type picks a case that replaces line, start, end or color), at least one key and no other.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'The repository notes library (Notes layer, note and text types, sticky-note component with a table) is a regular package, embedded in the app and applied by default: a new project is born with it, and a project opened from a schema older than 13 gains it on opening. It is removed through Specializations › Remove, like any other, and does not come back. String fields of the type accept several lines in the interface (the editor opens in several lines when the text has a break or goes past 60 characters, or with Shift+Enter; while the text has no line break, Enter saves and Shift+Enter breaks the line).',
      },
    ],
  },
  {
    id: 'decorative',
    title: 'Decorative type',
    blocks: [
      {
        kind: 'p',
        text: 'formatVersion 25 lets an annotation type be decorative (decorative: true). The instance of a decorative type is a decorative marking: it draws something in its own space (inside a container, in the container pixels and moving with it, or on the canvas), takes part in containment as a child like any marking and is never a parent, neither of a marking nor of a container. A frame around a grid of samples does not swallow them: clicking a sample selects the sample, and clicking the empty part of the frame selects the frame.',
      },
      {
        kind: 'p',
        text: 'A marking created from a decorative type is born decorative and at the back (first among its siblings, so it is drawn below them); after that the order follows Details like any marking. Adding an annotation of the type to an existing marking does not change its decorative flag. A decorative type without a component is valid: it gives a bare outlined marking.',
      },
      {
        kind: 'p',
        text: 'Use decorative for frames, brackets and divider lines of a documentation page; never for interface components. It is an error together with floating: true, together with structural: true and on an arrow-only type, at the path of decorative.',
      },
      { kind: 'code', code: DECORATIVE_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'decorative',
            text: 'Boolean, optional; defaults to false. From formatVersion 25 on only: in an earlier version the error is only allowed with formatVersion 25, at the type path.',
          },
        ],
      },
    ],
  },
  {
    id: 'applies-to',
    title: 'What the type applies to',
    blocks: [
      {
        kind: 'p',
        text: 'formatVersion 7 says what an annotation applies to with appliesTo on the type: "marking" (a marking, the default), "arrow" (an arrow, which links two markings and can have annotations per layer like any marking) or both. The annotations panel offers, for the selected marking, only the types that apply to markings, and, for the arrow, only those that apply to arrows. An arrow-only type (appliesTo: ["arrow"]) has no component or floating: an arrow has no component drawing.',
      },
      { kind: 'code', code: APPLIES_TO_EXCERPT },
      {
        kind: 'p',
        text: 'The "floating that points" pattern: a floating table (floating: true, with the table component) sits beside a screen and is linked to the element it describes by an arrow. The data (the events, the properties) lives in the annotation of the floating table; the agent reaches it through the arrows leaving the element. The ref column of a table is data, not an arrow: it holds a list of references to tuples (table rows, fields, free tuples) and no link is drawn.',
      },
      { kind: 'code', code: POINTING_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'appliesTo',
            text: 'List of "marking" and/or "arrow", optional; non-empty, without repetition. Defaults to ["marking"]. From formatVersion 7 on only: in an earlier version the error is only allowed with formatVersion 7, at the type path.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'formatVersion 21 adds appliesIn on the type: the container classes the type is meant for, a map from the id of a set of the specialization to a non-empty list of its classes (section "Containers (ready-made sizes)"). A marking whose container has a class in a listed set must have one of the listed classes (any of the listed ones inside a set, all the sets together); a marking with no class in that set (on the canvas, floating, or in a container with no choice in a chosen set) is not checked. A marking outside the listed classes is flagged as a pending item.',
      },
      { kind: 'code', code: APPLIES_IN_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'appliesIn',
            text: 'Optional, formatVersion 21 only: { "<set>": ["<class>", …] }, a non-empty object; each key is a set of the same specialization; each list is non-empty, without repetition, of classes of that set. Errors at the appliesIn.<set> path: the set "x" does not exist, "c" is not a class of "x", cannot be empty, repeated values. On a type that does not apply to markings in a container (arrow-only or floating) the error is appliesIn only on a type that applies to markings in a container. In an earlier version the error is only allowed with formatVersion 21, at the type path.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'formatVersion 30 adds usage on the type: when to use it, so a tool that looks for a component by its purpose finds the right one. when says what the type is for and when to choose it; whenNot says when another type is the right one; aliases lists the other names people ask for it by; emphasis says how prominent an instance is, either a level (high, medium or low) for the whole type or, by field, which options of one of its enum fields carry each level; related lists the types people confuse with this one or use next to it. usage is optional: a tool that reads it works without it and says what it inferred.',
      },
      { kind: 'code', code: USAGE_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'usage',
            text: 'Optional, formatVersion 30 only, on any type: a strict object with at least one of when, whenNot, aliases, emphasis and related. when and whenNot are one text of 1 to 400 characters each. aliases is 1 to 16 distinct texts (distinct after trimming and ignoring case and accents) of 1 to 48 characters. emphasis is "high", "medium" or "low", or { "field": "<key>", "high"?: […], "medium"?: […], "low"?: […] } with a top-level enum field of the type, at least one level, each option of the field in one place only. related is 1 to 12 distinct ids of types of the specialization, in any layer, never the type itself. Errors at the usage path: before 30 only allowed with formatVersion 30; an unknown key, an empty object, an empty or too long text, a repeated alias, a field that is not an enum of the type, an option the field does not have or listed twice, a related type that does not exist, the type itself or a repeated id.',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'usage is outside the version contract: adding, changing or removing it is never a break and needs no migration.',
          'A type without usage is never an error and never a warning, in a file of any version.',
        ],
      },
      {
        kind: 'p',
        text: 'formatVersion 31 adds styles on the type: named example looks of the type, as documentation and as an offer to whoever builds a screen; a style never enters a project by itself. Each style has a name, an optional description and the values of some of the type’s fields. A library that documents its styles does it in a "Styles" section of the type’s document, one line per style: a convention, not a format key.',
      },
      { kind: 'code', code: STYLES_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'styles',
            text: 'Optional, formatVersion 31 only, on any type: a non-empty list of { name, description?, values }. name is non-empty and unique in the type, ignoring case. values holds only fields of the type, never a ref field; each value is valid for its field and a table row has no _id, as in examples. Before 31 the error is only allowed with formatVersion 31, at styles.',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'styles is outside the version contract: adding, changing or removing it is never a break and needs no migration.',
          'At library level 3, an icon value (or an icon field default) that is not in the library’s icon set is a warning.',
        ],
      },
    ],
  },
  {
    id: 'notices',
    title: 'Notices (notices)',
    blocks: [
      {
        kind: 'p',
        text: 'formatVersion 10 lets the specialization warn about a type, a field or a table column with notices: a list of short notices, written by whoever generates the specialization, to record that two sources disagree (the contract says one thing and the code another), or that something is pending in one of them, deprecated or removed. The app shows the notice beside the type, the field or the column; the agent reads it when instantiating the type.',
      },
      { kind: 'code', code: NOTICES_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'kind',
            text: 'Required. One of removed (Removed: left the contract and must not be used), deprecated (Deprecated: the message says what to use instead), diverges (Diverges: the sources disagree, the message says on what) and pending (Pending: one source already has it and the other does not yet; the name of the platform or origin goes in the message). The severity is fixed: removed > deprecated = diverges > pending.',
          },
          {
            term: 'message',
            text: 'Required. What the person needs to know: non-empty text that is not only spaces.',
          },
          {
            term: 'since',
            text: 'Optional. Since when the notice holds: a real date in YYYY-MM-DD format.',
          },
          {
            term: 'ref',
            text: 'Optional, free non-empty text. Where the notice comes from (the contract page, the code file).',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'Notices are shown in the order removed, deprecated, diverges, pending and, within the same kind, in file order. Two notices with the same kind and message in the list are the error aviso repetido.',
          "A notice only informs: none, not even removed, prevents importing the specialization, applying it, creating an annotation of the type or accepting a proposal. It is not an incompleteness either: the Incomplete window does not change. The Catalog page shows the type's, the field's and the column's notices whether or not any annotation uses them; the annotation Details and the proposal review show none, and neither does the Notices window (which has only accessibility warnings).",
          'Outside the version contract: adding, changing or removing notices is compatible and never asks for a migration. Whoever generates the specialization rewrites on every run all notices of its own origin (the same ref) and leaves the others alone; a hand-curated notice only goes when its author reviews the doc. A generated notice disappears by itself when the difference between the sources disappears. Updating the specialization only through notices shows no impact.',
        ],
      },
    ],
  },
  {
    id: 'sources',
    title: 'Sources (sources)',
    blocks: [
      {
        kind: 'p',
        text: 'formatVersion 3 states which elements of an external system (a design tool, another component catalog…) each type corresponds to, and which source property each field comes from. An import agent uses it to know which component becomes which type without guessing from the name; the proposals it creates rely on this mapping. The app does not interpret system or the names: it only validates the structure. In formatVersion 4, a system declared in origins is executable: the specialization says how to read its JSON and build a screen of components.',
      },
      { kind: 'code', code: SOURCES_EXCERPT },
      {
        kind: 'terms',
        items: [
          {
            term: 'sources',
            text: 'Optional. On an annotation type: list of { system, id?, name? }, each with at least id or name (a type can correspond to several elements, e.g. old and new variants). On a field or table column: list of { system, name, values? }, the source property of the value.',
          },
          {
            term: 'system',
            text: 'Name of the source system. system, id and name are non-empty strings; comparisons are exact (case matters).',
          },
          {
            term: 'values',
            text: 'In a field source, only for enum fields (source value → one of the options) and, from formatVersion 42, for icon fields (source value → an icon name); the targets must exist in options or be icon names.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'sources only exists from formatVersion 3 on: in versions 1 and 2 the file is rejected with the version message instead of ignoring the sources.',
      },
      {
        kind: 'p',
        text: 'In an executable system (declared in origins, formatVersion 4 to 21; from 22 on sources are plain data and the file format plugin replaces origins):',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'path',
            text: 'In a field or column source: the path of the value inside the external node’s props (a.b[0].c, no [*]). Up to 21: required in a system declared in origins and forbidden in the others, and name becomes just the display name. From 22: valid in any system, as data for the plugins, and a source needs name or path.',
          },
          {
            term: 'slot',
            text: 'In a type source: the name of the component slot that receives the external node’s children.',
          },
          {
            term: 'ignore',
            text: 'In a type source: props the external node carries and the drawing does not use (no unknown-property warning). It is data for the file-format plugins.',
          },
          {
            term: 'origins',
            text: 'At the root: the executable declaration of each system, with node (node keys), screen (width, height, background and roots with anchor and scrim), booleans and examples (example screens). The app runs the declaration, never code from the specialization. Up to formatVersion 21; refused from 22.',
          },
          {
            term: 'kind',
            text: 'Optional on an origin (formatVersion 15). tree (default) reads a backend JSON through node and screen; measured takes a tree of measured rectangles through the import_measured op of the MCP and accepts only system, kind, name and booleans.',
          },
        ],
      },
      { kind: 'code', code: ORIGINS_EXCERPT },
    ],
  },
  {
    id: 'package',
    title: 'Library: the package',
    blocks: [
      {
        kind: 'p',
        text: 'With formatVersion 4, a specialization is a library: a package, which is the specialization folder with everything it cites. Every cited path is relative to the specialization file, with /, no .. or drive letter, and ends in the expected extension.',
      },
      { kind: 'code', code: PACKAGE_TREE },
      {
        kind: 'terms',
        items: [
          {
            term: 'component',
            text: 'On each type: the .json component file that draws it (format in docs/COMPONENT-FORMAT.md). Optional: a type without a component is still valid, it just has no drawing.',
          },
          { term: 'doc', text: 'On each type: the type’s markdown (.md) document.' },
          {
            term: 'notes',
            text: 'On each type (formatVersion 38): a package .md that is the free section of the Catalog’s component page, placed by catalogPage.sections (the id notes) and titled by catalogPage.notesTitle (optional; without it the section shows no heading). Never { repo, path }. Same markdown as doc, plus the blocks of the Catalog documents.',
          },
          {
            term: 'examples',
            text: 'On each type: examples with a unique name and a single mode, values (values of the type’s fields; a table field takes only the list of rows, as in the component’s preview, and ref is not accepted) or system with file (the JSON of a node of an origins system; up to formatVersion 21).',
          },
          {
            term: 'fonts',
            text: 'At the root: list of { family, file, weight?, style? } with a .ttf, .otf, .woff or .woff2 file. A missing font warns and the drawing uses the system font.',
          },
          {
            term: 'origins',
            text: 'At the root: the executable origin declaration (previous section), with example screens in examples (up to formatVersion 21).',
          },
          {
            term: 'migrations',
            text: 'At the root: the version contract (next section).',
          },
          {
            term: 'fileFormats',
            text: 'formatVersion 20, at the root: list of { id, name, extension, plugin, contract, scope?, description?, examples? }. id ([a-z0-9][a-z0-9-]*, unique) is cited as <specId>/<formatId>; plugin is a .js file of the package (at most 1 MiB); contract is required and only 1; scope is project (default), container or marking (marking from formatVersion 37: the format exports one marking and its descendants, and its plugin reads target.marking); each example has a unique name, a file in the format and, optionally, input (a .json projection, for a plugin that only has generate). The files must exist in the package. Outside the version contract.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'A fileFormats plugin is a text file of the package, read by the app and by the MCP server and copied with the package to specs/<id>/. It only ever runs isolated: it sees only its input, returns text or operations (which become a proposal for review), has no disk, network or storage, and has a time limit. The MCP server runs it (export_format, import_format and validate_library) and the app runs it too, isolated (Export in a format, Import from a format and the validation of a package).',
      },
      { kind: 'code', code: FILE_FORMATS_EXCERPT },
      {
        kind: 'p',
        text: 'In the app, Specializations › Apply folder… (Chrome and Edge) or Apply zip… checks the package through the three levels: errors block, warnings let you apply. Applying copies the whole folder to specs/<id>/ in the project; Update from folder… or from zip… rewrites the copy and Remove deletes it. A v4 or v5 specialization that cites no package file (no component, doc, examples, fonts or origins) works as a lone .json file; one that does is refused as a .json: the library needs the whole folder. The repository ships complete libraries in libraries/ (for example material3-compose, with 50 Material 3 types for Jetpack Compose and the Roboto font) and, in examples/libraries/sdui-backend/, the example of the executable origin.',
      },
      {
        kind: 'p',
        text: 'formatVersion 29 adds design at the root: the library’s own design rules, which the design guidance reads next to the generic ones. spacing gives the scale (a { "$tokens": "<group>" } or a list of numbers and { "$token" }) and the screen margin (one value, or one per class of a class set); typography.roles names the type roles; actions.primary lists the types (and the enum options) that are the primary action of a screen; rules holds own rules (id lib.<name>, topic, text, severity must or should, why) and changes to a generic rule (overrides, a required reason and off, params or check: false). A library may change or turn off any rule, a must one included, with its reason; nothing blocks it. The section is kept as written, outside the version contract.',
      },
      { kind: 'code', code: DESIGN_EXCERPT },
      {
        kind: 'p',
        text: 'topics on an entry of documents (formatVersion 29) lists the design topics that document covers: at least one distinct id among spacing, alignment, hierarchy, typography, color, layout, components, forms, states, navigation, content and accessibility.',
      },
      { kind: 'code', code: DOCUMENT_TOPICS_EXCERPT },
      {
        kind: 'list',
        items: [
          'Before 29, design and topics are the error only allowed with formatVersion 29. An app or MCP from before 29 reads the file as a newer version and does not apply it.',
          'Two warnings in a valid file: design-unknown-rule (an overrides with no such rule in the design guide catalog) and design-unknown-param (a params name the rule does not have). The catalog grows with the MCP version, and the guidance tool ignores an entry that has either.',
        ],
      },
      {
        kind: 'p',
        text: 'formatVersion 32 adds patterns at the root: the screen patterns of the library, each one a file of the package. id ([a-z0-9-]+, unique) names the pattern with the library id (ui/team-list); name is required; description is text; when and whenNot say, in up to 400 characters each, when the pattern fits and when it does not; aliases are 1 to 16 other names people ask for it by, of 1 to 48 characters, with the rules of usage.aliases; file is the pattern file, a .json path inside the package that no other entry names; doc is a .md path inside the package (the { repo, path } form is not accepted); appliesIn lists the container classes the pattern is meant for, set to classes, as on a type. The tools of this stage read these keys. The pattern file is described next.',
      },
      { kind: 'code', code: PATTERNS_EXCERPT },
      {
        kind: 'list',
        items: [
          'patterns is optional: a library without it is valid and every tool works without it. It has 1 to 50 entries and is kept as written, outside the version contract (adding, changing or removing an entry needs no migration).',
          'Before 32, patterns is the error only allowed with formatVersion 32. An app or MCP from before 32 reads the file as a newer version and does not apply it. The app validates and keeps the key and the files and shows nothing of them.',
          'Library validation, level 1: each file and doc must exist in the package (file not found: <path>, at patterns[i].file, patterns[i].doc or, from formatVersion 38, <type>.notes) and an empty doc or notes file is the warning empty document. The pattern file’s content is not opened there.',
        ],
      },
      {
        kind: 'p',
        text: 'formatVersion 40 adds inlineFormats at the root: the inline text formats of a library, for a text that carries its own tags (custom HTML, BBCode, a tag language of a server-driven UI). It is a list of one or more formats, each with id (lowercase letters, digits and hyphens, unique), tags and, optionally, name, delimiters (two distinct single characters that are not letters, digits, "/", "=", quotes or whitespace; default "<" and ">") and entities (true decodes &amp;, &lt;, &gt;, &quot;, &apos;, &nbsp;, &#<n>; and &#x<h>;; default false). tags maps each lowercase tag name to an object with any of style (the keys of a text run except text), before and after (text drawn around the content), hide: true (the content is not drawn), or icon alone (an icon run: with any other key it is the error icon goes alone in a tag). A tag reads only its own attributes, with $field, $has, $eq and $switch, and tokens; $index, $lines, $var, $provided, $style.name, $container.* and $anchor.* are the error not available in an inline format. Before 40, inlineFormats is the error only allowed with formatVersion 40, at inlineFormats. It is kept as written and is outside the version contract: adding, changing or removing a format needs no migration.',
      },
      {
        kind: 'p',
        text: 'formatVersion 33 adds catalogPage at the root: the layout of the component page in the Catalog. sections is a list of one or more distinct ids from doc, notes (from formatVersion 38), props, code, sources, gallery and playground: the list’s order is the page’s order and an id left out does not show (absent: all of them, in this order, notes right after doc). notesTitle (from formatVersion 38) is the optional heading of the notes section, 1 to 40 characters after trimming. header is a list of distinct parts from id (the type id and layer line), description and notices: a listed part shows, in that fixed order, and [] shows none (absent: all three).',
      },
      { kind: 'code', code: CATALOG_PAGE_EXCERPT },
      {
        kind: 'list',
        items: [
          'A section that is empty for a type never shows, in every library, with or without the key: doc (no document; one in an external repository is never empty), props (no field), notes (no notes key, a missing file or a blank one), code (no code entry), sources (no source group), gallery (no component and no example) and playground (no component). The page shows no empty-state text. The type name, the container mark, the Add button and the “component did not load” error always show.',
          'A section left out while some type declares its data is allowed, with no warning: the data stays in the file and in the MCP reads. There is one list for every type.',
          'Before 38, notes on a type, the notes id and notesTitle are each the error only allowed with formatVersion 38, at its own path. Before 33, catalogPage is the error only allowed with formatVersion 33. The key is kept as written, outside the version contract (adding, changing or removing it never requires a migration). An app or MCP from before 33 reads the file as a newer version and does not apply it.',
        ],
      },
    ],
  },
  {
    id: 'tokens',
    title: 'Design tokens',
    blocks: [
      {
        kind: 'p',
        text: 'tokens (formatVersion 15, optional, at the root) holds the named design values of the library: colors, radii, spacings and font families. Format 4 components read each value with { "$token": "name" } instead of repeating the literal in every node. Changing the value in one place changes the whole drawing.',
      },
      { kind: 'code', code: TOKENS_EXCERPT },
      {
        kind: 'list',
        items: [
          'modes: a non-empty list of distinct names in the format [a-z0-9][a-z0-9-]*. The convention is ["light", "dark"].',
          'values: the token name ([a-z0-9][a-z0-9-]*) points to a value, which is text (a #rrggbb color, rgba(…) or a font family) or a number (radius, spacing, size, weight).',
          'A simple value applies in every mode. A per-mode value is an object with all the modes of modes (and only them), all of the same type: mixing a color in one mode and a number in another is an error.',
          'Built-in: font-sans and font-mono exist in every library, even without tokens, and are the embedded Mapping Sans and Mapping Mono; the specialization can redefine them in values. Text without font.family uses font-sans.',
          'In this version the drawing always uses the first mode of modes; an undeclared mode falls back to the first, without a warning.',
          'Validation errors, with the path in tokens: only allowed with formatVersion 15, a name outside the pattern, empty modes or with a repeated name, a per-mode value missing a mode (or with a mode that is not in modes) and values of different types across modes. In library validation (level 2), a $token with a missing name or the wrong type is also an error.',
        ],
      },
      {
        kind: 'p',
        text: 'From formatVersion 23, tokens is a system of named values: several independent axes, aliases, composite values and metadata. The first entry of each axis is its default; the drawing picks one entry per axis, and an axis or entry it does not pick uses the default.',
      },
      { kind: 'code', code: NAMED_VALUES_EXCERPT },
      {
        kind: 'list',
        items: [
          'axes: an object axis name → a non-empty list of distinct entry names ([a-z0-9][a-z0-9-]*). modes is the axis mode; modes and axes together are the error use modes or axes, not both, and axes before 23 is only allowed with formatVersion 23. In 23 neither is required: without them no value may vary.',
          'Per-axis value: { "$axis": "<axis>", "<entry>": <value>, … } with all the entries of the axis and only them. A branch is any value, or another $axis of a different axis; every branch has the same kind (and a composite the same fields).',
          'Alias: { "$token": "name" } anywhere a value goes (a whole entry, a branch or a composite field); in a color it also takes alpha and over. It may read one field of a composite ("title.size") and the built-ins font-sans and font-mono, and it always resolves in the reader’s selection. Errors: a missing token, a token cycle (a → b → a), alpha or over on a non-color, and a whole composite where a scalar is expected.',
          'Composite value: a plain object of named fields ([a-z][a-zA-Z0-9]*), at least one, each a literal, an alias to a scalar or a per-axis value of those, with no nested composite. In a library with modes, a plain object whose keys are exactly the modes is still the per-mode value of 15 to 22, not a composite.',
          'Metadata: an entry may be { "$value": <value>, "$description": "…", "$group": "<name>", "$notices": […] }. $value is required, $group follows [a-z0-9][a-z0-9-]* (and names a group for { "$tokens": "<group>" } in suggestions), $notices is the notice list of version 10, and another $ key is an unknown key. The wrapper only exists at entry level.',
          'tokens in all its forms are outside the version contract.',
        ],
      },
    ],
  },
  {
    id: 'icons',
    title: 'Icon set',
    blocks: [
      {
        kind: 'p',
        text: 'icons (formatVersion 15, optional, at the root) is the path of one .json file of the package, relative to the specialization file (without ., .. or a drive, with /). The file holds the library icons; the icon node of format 4 components picks one by name.',
      },
      { kind: 'code', code: ICONS_EXCERPT },
      {
        kind: 'list',
        items: [
          'format is mapping-icons and formatVersion is 1, 2, 3 or 4 (2 is 1 plus mirror per icon; 3 is 2 plus fillRule per path; 4 is 3 plus the gradient fill and the clip; 1, 2 and 3 are still accepted). viewBox (positive [width, height]) is required and applies to every icon that does not bring its own.',
          'mirror (formatVersion 2 of the file, per icon, default false): the icon flips horizontally when the reading direction is rtl (an arrow, a chevron; a clock, no). The icon node can override it with its own mirror. mirror in a formatVersion 1 file is the error only allowed with formatVersion 2.',
          'icons: the icon name (^[a-z0-9][a-z0-9-_]*$) points to { viewBox?, mirror?, clip?, paths }. paths is a non-empty list of { d, fill?, stroke?, width?, cap?, join?, fillRule? }: d is the SVG data; fill and stroke are true (the color of the icon node), false (nothing) or a color of their own; width is the stroke width in viewBox units (default 1); cap (butt, round, square) and join (miter, round, bevel) as in the component stroke.',
          'fillRule (formatVersion 3 of the file, per path, nonzero by default or evenodd): with evenodd the inner shapes of a path (the hole of a ring, the middle of a self-intersecting star) are cut out, as in SVG. It applies to the fill only. fillRule in a formatVersion 1 or 2 file is the error only allowed with formatVersion 3.',
          'Gradient fill and clip (formatVersion 4 of the file): a path fill may be a gradient { type: linear, angle | from and to, stops }, { type: radial, center?, radius?, stops } or { type: angular, center?, angle?, stops }, measured in the icon viewBox (center in fractions, radius and from/to in viewBox units); stops are at least 2 { offset 0 to 1, color } with literal colors, and the color of the icon node does not tint a gradient. The icon clip { d, fillRule? } (in viewBox units) clips every path of the icon. A gradient or clip in a formatVersion 1 to 3 file is the error only allowed with formatVersion 4.',
          'From formatVersion 31 an icon field holds the name of one of these icons (or <pack>:<name> for a project pack, later) and the icon node reads it; the field’s default can only be a name of this set.',
          'The file is part of the package: the app copies it with the folder, and a specialization that declares icons is not valid as an isolated file.',
          'Library validation: level 1, the file exists and is a valid mapping-icons; level 2, every literal name of an icon node exists in the set; level 3, an option of an enum field read by the name of an icon node that is not in the set raises a warning.',
        ],
      },
    ],
  },
  {
    id: 'contract',
    title: 'Version contract',
    blocks: [
      {
        kind: 'p',
        text: 'version is the package version. When it goes up, each difference is additive (it only adds: a type, an optional field, an enum option, a component, a document, an example, a font, or a new drawing without changing the fields) or breaking (it removes or renames a type, a field or an enum option, makes a field required or changes a field’s type). In formatVersion 12 the roles (childRoles) are in the contract: removing a role from a type or giving roles to a type that had none is breaking, and adding a role to a type that already had roles is additive. Layers, labelField, allowedChildren, requiresOwner, description, tags, code, platforms and sources are outside the contract, and so are the role name and description, the order of childRoles and childRolesLabel.',
      },
      {
        kind: 'p',
        text: 'Every breaking change needs a step in migrations, which links two package versions (from and to) and lists declarative steps. A field can be cited by key or by table.column.',
      },
      { kind: 'code', code: MIGRATIONS_EXCERPT },
      {
        kind: 'terms',
        items: [
          { term: 'rename-type', text: 'Type renamed (from → to).' },
          {
            term: 'remove-type',
            text: 'Type removed; mode (convert or delete) says where its annotations go.',
          },
          { term: 'rename-field', text: 'Field renamed (from → to).' },
          { term: 'remove-field', text: 'Field removed.' },
          {
            term: 'add-field',
            text: 'formatVersion 24. Field (type, field; or table.column) that comes back after a remove-field of an earlier migration, with another meaning: it keeps the checks of each version honest, covers no break and moves no value.',
          },
          {
            term: 'map-values',
            text: 'Enum option removed: each old value points to a current option.',
          },
          {
            term: 'fill-field',
            text: 'Field that became required, new required field or changed type: the default takes its place.',
          },
          {
            term: 'rename-role',
            text: 'formatVersion 12. Role renamed on the owner type (type, from → to). If to already existed, the two roles merge. No loss and nothing pending.',
          },
          {
            term: 'remove-role',
            text: 'formatVersion 12. Role removed from the owner type (type, role); mode says where the children go: clear keeps the link and drops the role (a loss; pending if the owner still has roles), unlink detaches the child (a loss; pending owner if the child type requires an owner).',
          },
          {
            term: 'set-role',
            text: 'formatVersion 12. A type that gained roles: gives the role (type, role) to the owner’s children that have none, only those of childType when it comes. It fills and never overwrites; it never causes a loss. Use it before the child’s rename-type so the information is kept.',
          },
          {
            term: 'copy-field',
            text: 'formatVersion 19. Copies from into to (type, from, to), both fields or both columns of the same table, on the annotations that match when (an object of top-level fields, each with text, a number or a list; all keys must match). from keeps its value, to is only filled when empty, and it never causes a loss. It covers no break: use it for an additive update that splits a field. The keys of when are fields of the type; in an enum each value is an option.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'An example of a v12 specialization with the three role steps (the annotations only change the link, parentRole, never the child itself):',
      },
      { kind: 'code', code: ROLES_MIGRATION_EXCERPT },
      {
        kind: 'p',
        text: 'When updating, the app runs the chain steps on the project’s annotations and shows the impact first: the steps with their counts, the losses highlighted (deleted values or annotations) and the pending items that open in Incomplete. A breaking change without a step refuses the update, and Undo restores the library and the data together.',
      },
    ],
  },
  {
    id: 'librarycheck',
    title: 'Library validation',
    blocks: [
      {
        kind: 'p',
        text: 'A package is validated on three levels, in order. An error prevents use; a warning allows it.',
      },
      {
        kind: 'list',
        items: [
          'Level 1, each file alone and strict: the specialization, each cited component and each document. A cited file that is missing is an error; a package file nobody cites is a warning.',
          'Level 2, consistency between files: the declared slot exists in the component, the fields the drawing uses exist in the type (error), the example files exist, the scrim is a type, the font has a file (warning) and, with the previous version, the version contract.',
          'Level 3, drawing proof: each component is drawn with the preview and with each example, at the initial and the minimum size, and each external-system example goes through the declaration. Engine warnings carry (aproximado), because outside the browser the text is measured approximately.',
        ],
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'error',
            text: 'Prevents using the package (missing or invalid file, a field the drawing uses that does not exist, a version break without a step).',
          },
          {
            term: 'warning',
            text: 'Allows use: missing font, unused file, a field the drawing does not use (unless it is codeOnly) and a codeOnly field that the drawing uses, content larger than the box, an inherit name that no frame or component node of the library offers.',
          },
        ],
      },
      { kind: 'code', code: ISSUE_EXCERPT },
      {
        kind: 'p',
        text: 'The repository’s material3-compose library passes with zero errors and zero warnings. The app, the MCP server (validate_library) and the skill call the same validation.',
      },
    ],
  },
  {
    id: 'validation',
    title: 'Validation rules',
    blocks: [
      {
        kind: 'p',
        text: 'When applying, error messages carry the path, e.g. layers[1].annotationTypes[0].fields[2].type: "numero" is invalid; use "number".',
      },
      {
        kind: 'list',
        items: [
          'format, formatVersion (1 to 48), id, name and version required; version an integer ≥ 1;',
          'person and mentions need formatVersion 39 (below it, only allowed with formatVersion 39, at the key); person is top-level only and takes no default, suggestions, completion, linkedRef, mentions or tags; multiple only on person; mentions only on a top-level string field; a mentions field whose completion rule matches @ gets the warning mentions-completion;',
          'unique layer ids; type ids unique across the whole specialization; key unique in the type and in the columns; no key starting with _;',
          'allowedChildren only references existing types, in another layer (from formatVersion 13, also in the owner’s own layer);',
          'every type with requiresOwner: true appears in the allowedChildren of some type (in formatVersion 11, in the resolved set of children of some owner: by id, by whole layer or by group);',
          'default compatible with the type (and present in options for enum); ref without default;',
          'columns with simple types only or, in formatVersion 7, ref (with accepts; from formatVersion 34 a column may be a table, up to 4 levels); rowLabel required on a table with tags and pointing to a string column;',
          'formatVersion 35, object: version 35 only (before it the error is only allowed with formatVersion 35, at its type); fields required and not empty, keys unique per object; required, default, options, accepts, tags and rowLabel refused on the object; group, codeOnly and appearance refused on an inner field (only valid on a top-level field); an inner visibleWhen cites only enum, string or number siblings of the same object, never itself; inner required with visibleWhen is valid; objects and tables nest at most 4 levels together (a field nests at most 4 levels of tables and objects, at the type of the fifth);',
          'labelField points to a string field of the type;',
          'accepts with at least one tag, free: true or annotations; tags in the [a-z0-9-]+ format;',
          'formatVersion 14, accepts.annotations: version 14 only (before it the error is only allowed with formatVersion 14, at the …accepts.annotations path of the field or column); a non-empty list of type ids or { layer, groups } clauses of the same specialization; the errors are those of allowedChildren: a layer, group or type that does not exist;',
          'formatVersion 15, tokens: only in version 15 (before it the error is only allowed with formatVersion 15, at the path tokens); modes a non-empty list of distinct names [a-z0-9][a-z0-9-]*; token names in the same pattern; each value is text or a number, simple or with all the modes (and only them) of the same type;',
          'formatVersion 15, icons: only in version 15 (at the path icons); a relative package path ending in .json, without ., .. or a drive; the file it points to is checked by library validation;',
          'formatVersion 15, structural: only in version 15 (at the path …annotationTypes[n].structural); boolean; true with component in the same type is an error;',
          'formatVersion 15, origins[].kind: only in version 15 (at the path origins[n].kind); tree (default) or measured; measured accepts only system, kind, name and booleans (node, screen and examples are an error, with the path);',
          'formatVersion 16, calls and formats, and a path or positional in params: only from version 16 (before it the error is only allowed with formatVersion 16, at the path of each one); the formats template must contain {value}; a path in params must have its first segment in calls ("<name>" is not in calls). signature, ignore and fieldModels are accepted from 16 to 44 and never read; from 45 each is the error only allowed up to formatVersion 44. formatVersion 45, null in a variants case params or slots: only from version 45 (before it the error is only allowed with formatVersion 45) and only for a key the base declares (null only removes a key the base declares).',
          'formatVersion 17, slots on the type and on the code: only in version 17 (before it the error is only allowed with formatVersion 17, at the path of each one); the id of a slot follows [a-z][a-zA-Z0-9_-]* and is unique in the type; accepts uses the allowedChildren syntax (existing types, layers and groups) and cannot be empty; max is an integer ≥ 1; the package validator requires each slot of the type and each key of code.slots to be a slot of the component (slot does not exist in the component), and a code.slots parameter that the cited sheet does not have with role slot is only a warning.',
          'formatVersion 18, accessibility at the root and on the type: only in version 18 (before it the error is only allowed with formatVersion 18, at the path of each key); role is one of the listed roles; touchTarget has width and height above 0 and mode visual or expanded, and on a type it needs an interactive role; label.fields are string or enum fields of the type; the id of a part is unique and its when is a field, a table or table.column that exists; a part has no touchTarget.',
          'platforms: id in the [a-z0-9-]+ format, unique, and name required; platforms and code from formatVersion 2 on; sources (external origins) from formatVersion 3 on;',
          'formatVersion 11, children by layer and group: version 11 only (before it the error is only allowed with formatVersion 11, at the exact path); each allowedChildren item is a type id or a strict { layer, groups } clause (any other property is an error, and so is an empty groups); errors: a layer that is not a layer of the specialization or is the owner’s own before formatVersion 13 (children must be in another layer) and a group that does not exist in the clause’s layer; requiresOwner is checked against the resolved set; layer groups with a non-empty id unique in the layer and a non-empty name; type groups non-empty, without repetition and only from its own layer; warnings: 20 ids or more in text in the same allowedChildren and a group no type uses;',
          'formatVersion 23, named values in tokens: axes, aliases, composites, per-axis values and the $value wrapper only in version 23 (before it tokens.axes is only allowed with formatVersion 23 and modes stays required); modes and axes together are use modes or axes, not both; the axis, alias, composite and wrapper rules and their messages are in "Design tokens";',
          'formatVersion 23, { "$tokens": "<group>" } in suggestions: version 23 only (before it the error is only allowed with formatVersion 23, at the item path); only on a string field or column; no token in group "x" and the token "<name>" of group "x" is not fixed text; the list that results from the expansion follows the rules of suggestions (up to 200);',
          'formatVersion 36 and 40, arrows on the type: on a marking type from version 36 and on a type that applies to arrows from 40 (before it the error is only allowed with formatVersion 36 or 40, at the path of arrows, even for an empty object); an object with at least one key and only line, start, end, color and variants (any other key is unknown key, at the key); line is solid or dashed and start and end are none, arrow, open-arrow, hollow-triangle, diamond, hollow-diamond or dot, each error at its own path; below 40, start, color, variants and the markers past arrow, dot and none are only allowed with formatVersion 40, at their own path; color is #RRGGBB or a { "$token" } of a color token; variants.field is a top-level enum field of the type, each case is an option of it with at least one of line, start, end and color, and there is at least one case;',
          'formatVersion 25, decorative on the type: version 25 only (before it the error is only allowed with formatVersion 25, at the type path); a boolean; true together with floating: true, with structural: true or on an arrow-only type is an error, at the path of decorative;',
          'formatVersion 26, except in a slot’s accepts clause: version 26 only (before it the error is only allowed with formatVersion 26, at the except path of the clause); a non-empty list of unique type ids, each one a type that the clause covers (its layer and, with groups, one of its groups), otherwise the type "<id>" is not covered by this clause, at except[e]; allowedChildren and accepts.annotations still refuse except as an unknown property;',
          'formatVersion 26, fieldGroups, group and visibleWhen: version 26 only (before it the error is only allowed with formatVersion 26, at the path of the key); group and visibleWhen only on a top-level field (on a table column the error is only valid on a field, not on a table column); a fieldGroups id is [a-z0-9-]+ and unique, a group that no field cites is the field group "<id>" has no field, and a group that is not declared is the field group "<id>" is not declared in fieldGroups; a visibleWhen is a non-empty object whose keys are top-level enum, string or number fields of the type (the field "<key>" does not exist in the type, or visibleWhen only cites enum, string or number fields), never the field itself and, in a group, never a field of that group; required: true on a field with visibleWhen or in a group with visibleWhen is a required field cannot be hidden: remove required or visibleWhen;',
          'formatVersion 41, placeholder, swatches, $any and $style: version 41 only (before it the error is only allowed with formatVersion 41, at the path of the key); placeholder only on a top-level string field and not empty (spec.topLevelOnly on a column or an inner field, spec.onlyStringField on another type); swatches only on a color field or column (spec.swatchesOnlyColor), 1 to 24 items (spec.swatchesCount), each #RRGGBB (spec.notAColor) and none repeated without regard to case (spec.swatchesRepeated); $any a non-empty list of conditions (spec.visibleWhenAnyList), none of them holding another $any (spec.visibleWhenAnyNested); $style a boolean (spec.visibleWhenStyleBoolean); neither $any nor $style in the visibleWhen of an inner field of an object (spec.visibleWhenInnerKey); a map-values step into a field that became color needs a #RRGGBB target;',
          'formatVersion 48, suggestions on a number field, column or inner field: version 48 only (before it the error is only allowed with formatVersion 48, at suggestions); 1 to 200 finite, distinct numbers, and another item (suggestions of a number field are finite numbers) or a repeat is an error at the item;',
          'formatVersion 28, completion: version 28 only (before it the error is only allowed with formatVersion 28, at completion) and only on a string field or column; rules a list of 1 to 32 rules (cannot be empty, at most 32 rules), a rule with only after, items, itemsBy and insert; after of 1 to 200 characters (at most 200 characters) in the supported subset (not supported in a completion pattern: backreference, lookahead, lookbehind or another construct; invalid pattern: <reason>; repeat count above 100) with a capture group (a rule needs a capture group for the typed text); items a list under the rules of suggestions or a map of lists (an items map needs itemsBy; itemsBy needs an items map; "<name>" is not a named group of after); insert with $item, $0 at most once and $$ (unknown placeholder: $<x>, $0 more than once, insert cannot have a line break).',
          'formatVersion 29, design and topics: version 29 only (before it the error is only allowed with formatVersion 29, at design and at documents[n].topics); design is a strict object with at least one of spacing, typography, actions and rules, and each object inside it is strict; spacing.scale is { "$tokens": "<group>" } of a group of number tokens or a list of at least 2 numbers above 0 or { "$token": "<name>" }; spacing.screenMargin is a number from 0, a { "$token" } or { by, values } with by a class set of the specialization and a value for any of its classes (a class left out uses the default by width); typography.roles is { "$tokens": "<group>" } or a list of token names, each a composite with a number size or a number token; actions.primary is a list of { type, where? } with a type of the specialization and where naming enum fields of the type and their options; rules is a list of own rules { id, topic, text, severity?, why? } (id lib.<name> and unique, topic one of spacing, alignment, hierarchy, typography, color, layout, components, forms, states, navigation, content and accessibility, text of 1 to 500 characters, severity must or should) and changes { overrides, reason, off?, params?, check? } (overrides a generic rule id, once; reason of 1 to 500 characters, required; at least one of off, params and check; off true excludes the other two; params numbers from 0; check only false), and a library may change or turn off any rule, a must one included, with its reason; topics on a document is a list of at least one distinct topic id of the twelve above. Two warnings, in a valid file: design-unknown-rule (an overrides that no rule of the design guide catalog has) and design-unknown-param (a params name the rule does not have); the catalog grows with the MCP version and the guidance ignores an entry that has either.',
          'formatVersion 38, notes on a type: version 38 only (before it the error is only allowed with formatVersion 38, at <type>.notes); text that is a package .md path, with the rules of a text doc (must be text for an object; an invalid path or a wrong extension as for doc); the notes id of catalogPage.sections and catalogPage.notesTitle are version 38 only too, at their own path; notesTitle is text (must be text) of 1 to 40 characters after trimming (cannot be empty, at most 40 characters). No warning in any case.',
          'formatVersion 40, inlineFormats: version 40 only (before it the error is only allowed with formatVersion 40, at inlineFormats); a list that is not empty (must be a list of inline formats, cannot be an empty list) of objects with only id, name, delimiters, entities and tags (unknown key: <key>, at the key); id lowercase letters, digits and hyphens and unique (inline format "<id>" repeated); name non-empty text; delimiters two distinct single characters; entities true or false; tags a non-empty object of lowercase tag names, each an object with only style, before, after, hide and icon (hide only true; icon alone: icon goes alone in a tag; $index, $lines, $var, $provided, $style.name, $container.* and $anchor.* are not available in an inline format: <name>);',
          'formatVersion 33, catalogPage: version 33 only (before it the error is only allowed with formatVersion 33, at catalogPage); an object that is not empty (must be an object, cannot be empty), with no key besides sections, header and notesTitle (notesTitle from formatVersion 38) (unknown property); sections a list (must be a list of section ids) that is not empty (cannot be empty; remove the key or list at least one item); header a list (must be a list of header parts; [] is valid); each item text (must be text), one of the ids (section "<id>" is invalid; use doc, notes, props, code, sources, gallery or playground, with notes only from formatVersion 38 on; header part "<p>" is invalid; use id, description or notices) and not repeated (section "<id>" repeated, header part "<p>" repeated, at the repeat). No warning in any case.',
          'formatVersion 32, patterns: version 32 only (before it the error is only allowed with formatVersion 32, at patterns); a list of 1 to 50 entries (cannot be empty, at most 50 patterns), each a strict object; id required, [a-z0-9-]+ and unique; name required; description, when and whenNot text that is not empty, when and whenNot up to 400 characters; aliases 1 to 16 texts of 1 to 48 characters, distinct after trimming and ignoring case and accents; file required, a .json package path that no other entry names (file "<path>" is already the file of the pattern "<id>"); doc a .md package path; appliesIn as on a type, without the rule about where a type applies. At library level 1 each file and doc must exist (file not found: <path>) and an empty doc is a warning (empty document). A library without patterns is never an error or a warning.',
          'formatVersion 31, color, icon, appearance and styles: version 31 only (before it the error is only allowed with formatVersion 31, at the path of the type of the field or column, of appearance or of styles); a color default is #RRGGBB and an icon default is a library name ([a-z0-9][a-z0-9-_]*, never <pack>:<name>); appearance is true or false, only on a top-level field that is not a ref (an error on a ref field and on a table column); styles is a non-empty list of strict objects with a name (non-empty, unique in the type ignoring case), an optional description and values with only fields of the type, never a ref field, each valid for its field and with no _id in a table row.',
          'formatVersion 30, usage on the type: version 30 only (before it the error is only allowed with formatVersion 30, at usage); a strict object with at least one of when, whenNot, aliases, emphasis and related; when and whenNot of 1 to 400 characters; aliases a list of 1 to 16 texts of 1 to 48 characters, distinct after trimming and ignoring case and accents; emphasis a level or { field, high?, medium?, low? } with field a top-level enum field of the type, at least one level, each option of the field, in one place only; related a list of 1 to 12 distinct ids of types of the specialization, never the type itself. A type without usage is never an error or a warning.',
          'formatVersion 27, touchTarget.spacing at the root and on the type: version 27 only (before it the error is only allowed with formatVersion 27, at the path touchTarget.spacing, even for false); a value that is not true or false is must be true or false; true with mode "expanded" is spacing: only valid with mode "visual"; true with a width different from the height is spacing: needs width equal to height.',
          'formatVersion 24, codeOnly on a field: version 24 only (before it the error is only allowed with formatVersion 24); a boolean; on a table column the error is only valid on a field, not on a table column;',
          'formatVersion 24, add-field step in migrations: version 24 only (before it the error is only allowed with formatVersion 24, at migrations[i].steps[j].op); strict keys type, field; type is a type of this version and field is a field or a table.column of it; each version is checked against its own fields (rebuilt from the file by undoing the later migrations), so a remove-field of a field that a later add-field brings back is valid; a remove-field of X followed by add-field of X in the same migration is valid; warning: an add-field of a field that the previous version already had (library.fieldAlreadyInVersion);',
          'formatVersion 22, plain sources: origins at the root and system with file on a type example are refused (only allowed up to formatVersion 21, at the key); path on a field or column source is valid for any system, with valid syntax and no [*]; slot and ignore on a type source are valid for any system (slot still needs the component slot at the package level, ignore has no repeats); a field or column source needs name or path; no system is executable;',
          'formatVersion 21, containerClasses, classes on a ready-made size and appliesIn on the type: version 21 only (before it the error is only allowed with formatVersion 21, at the path of each key); a set has a unique id in [a-z0-9-]+ that is never width or height, a non-empty name and a non-empty list of classes with ids unique in the set; by is "width" or "height"; in a computed set (with by) every class but the last has below, a number above 0 that increases along the list (the error is at the class: below is required in every class but the last, the last class has no below, below must increase along the list), and in a chosen set below is an error; classes on a ready-made size names a chosen set of the specialization and one of its classes; appliesIn is a non-empty object whose keys are sets of the specialization and whose values are non-empty lists, without repetition, of classes of that set (at appliesIn.<set>), and only on a type that applies to markings and is not floating; formatVersion 21, documents: version 21 only (before it the error is only allowed with formatVersion 21, at the path documents); a non-empty list of strict { id, name, doc }, id in [a-z0-9-]+ and unique, name non-empty, doc a package .md or { repo, path } with a repo declared in docRepos (a text doc is a cited package file; a { repo, path } one counts as a use of its repository); formatVersion 21, accessibility.variants: version 21 only (before it the error is only allowed with formatVersion 21, at accessibility.variants); field is an enum field of the type (not a field of the type, must be an enum field of the type); cases has at least one case (declare at least one case) and each key is an option of the field; a case declares role, label or both (empty case: declare role or label); role is on the list; the label fields are string or enum fields of the type; any other key, touchTarget and parts included, is unknown key; the warning label-without-role also covers a case whose resolved role is absent or none and that declares a label;',
          'formatVersion 20, fileFormats: version 20 only (before it the error is only allowed with formatVersion 20, at fileFormats); a list of strict objects (another key is unknown key: <key>, at its exact path); id is [a-z0-9][a-z0-9-]* and unique, name is not empty, extension is [a-z0-9]+, plugin is a package path ending in .js, contract is required and only 1, scope is project, container or marking (marking only from formatVersion 37, otherwise only allowed with formatVersion 37, at fileFormats[i].scope; any other value is invalid scope); each example has a non-empty name, unique in the format, a file that is a package path and an optional input that is a .json package path; level 1 of the library validator checks that the plugin, the example files and the input exist in the package and that the plugin has at most 1 MiB (error at fileFormats[i].plugin); nothing here runs a plugin;',
          'formatVersion 19, copy-field step in migrations: version 19 only (before it the error is only allowed with formatVersion 19, at migrations[i].steps[j].op); strict keys type, from, to and when; type is a type of this version and to is a field or column of it; from may not exist; from and to are both fields or both columns of the same table, never a table field and never the same; when is not empty, its keys are top-level fields of the type that are not table or ref, each value is text, a number or a non-empty list of them and in an enum each value is an option; warning: a from that was not a field of the type in the previous version;',
          'formatVersion 12, role steps in migrations: rename-role, remove-role and set-role in version 12 only (from 4 to 11 the error is only allowed with formatVersion 12, at migrations[i].steps[j].op); strict keys; rename-role: type is a type of this version with childRoles, to is one of its roles and from is not; remove-role: type is a type of this version, role is not one of its roles and mode is clear or unlink; set-role: type has childRoles, role is one of its roles and childType only checks the id format; warning: a rename-role.from or remove-role.role that was not a role of the type in the previous version;',
          'formatVersion 11, childRoles and childRolesLabel: version 11 only; childRoles non-empty, of strict { id, name, description? }, with a non-empty id unique in the type and a non-empty name; only on a type with allowedChildren; childRolesLabel non-empty text and only with childRoles; without it the app uses "Role";',
          'formatVersion 11, docRepos and doc object: version 11 only; docRepos[n] with the rules of a platform repo (url required, http(s):// without spaces, urlTemplate optional with {path}, ref optional non-empty) and an id in the [a-z0-9-]+ format, unique; doc object { repo, path } strict: repo must be in docRepos, path relative (no ., .. or leading /), ending in .md and without #; the text doc is still valid from version 4 on; warning: a docRepos repository no doc uses;',
          'formatVersion 10, notices: only in version 10 (before it the error is only allowed with formatVersion 10, at the type, field or column path); a list of strict objects with kind (pending, deprecated, diverges or removed) and message (not empty or only spaces) required, since (a real YYYY-MM-DD date) and ref (non-empty text) optional; two notices with the same kind and message are the error repeated notice (aviso repetido), at the path of the second; any other property is refused;',
          'formatVersion 7, floating, appliesTo and ref column: version 7 only (before it the error is only allowed with formatVersion 7); floating is boolean; appliesTo is non-empty, without repetition, with "marking" and "arrow" only, and an arrow-only type has no component or floating;',
          'formatVersion 23, background token: containers[n].background (and, in an origin, screen.background, as the whole value, as an entry of values and as default) may be { "$token": "name" } from version 23 (containers) or 15 (origins end at 21); before it the error is only allowed with formatVersion 23 (15 in an origin); the name is a token of the same specialization with a color value, otherwise the error the token "x" does not exist in the specialization tokens or the token "x" is a number, but a color is expected here, at the path of the background; any other key beside $token is rejected;',
          'formatVersion 6, containers: version 6 only (before it the error is only allowed with formatVersion 6); id in the [a-z0-9-]+ format and unique in the list; name non-empty; width and height integers from 1 to 20000; background optional, #RRGGBB (or a color token from version 23, next bullet); any other property is rejected;',
          'formatVersion 5, repo: version 5 only, inside a platforms entry (before it the error is only allowed with formatVersion 5); url required, starting with http:// or https://; urlTemplate optional, http(s):// and containing {path}; ref optional, non-empty text; any other property is rejected. A platform with a path on some type and no repo is only a warning (path-without-repo);',
          'code only in specializations with platforms; the ids in code must exist in platforms;',
          'keys of params and values must be fields of the type; values only for enum (keys that exist in options) and, from formatVersion 42, for icon (keys that are icon names); symbol required and path, if present, relative to the platform repo root;',
          'formatVersion 4: fonts, origins, migrations, component, doc and examples only from version 4 on, with relative package paths and the right extension; fonts without a repeated family + weight + style; examples with a unique name and a single mode; path only in a system declared in origins (and required there), slot and ignore only there (ignore also next to signature, formatVersion 16); migrations with coherent from and to and steps that cite types and fields that exist;',
          'color in the #RRGGBB format; unknown properties are rejected.',
        ],
      },
    ],
  },
  {
    id: 'example',
    title: 'Annotated example: SDUI',
    blocks: [
      { kind: 'code', code: SDUI_EXCERPT },
      {
        kind: 'list',
        items: [
          'Two layers: Components and Events, each with its own types.',
          'Button: id is required (without it the annotation is incomplete) and estilo starts as primary (default).',
          'Button lists onClick in allowedChildren, and onClick has requiresOwner: an onClick only exists attached to a Button.',
          'Input.dado is a ref: it accepts attributes with the data-field tag (e.g. the attribute rows of the Data model’s Class) and also tuples of free-form annotations.',
          'platforms declares the two code targets where the agent writes the solution, android and bff, each with the repo of its library (url, the urlTemplate of a file link and the ref the code corresponds to).',
          'code says how to create an instance of each type: on android, symbol is the composable to call (com.app.ds.DSButton) and path is the file that defines it, relative to the repo root; on bff, symbol is the Kotlin function that generates the JSON node (com.app.bff.sdui.button), not the node name. The agent reads the file to see the signature and writes the call.',
          'params gives the name each field is passed with (estilo goes in style on Android and in variant on the BFF) and values how the enum value is written in the code (primary becomes ButtonStyle.Primary); notes guides (the BFF function returns the component node in the screen JSON).',
          'The full example (with table, number, labelField and more) can be downloaded below.',
        ],
      },
    ],
  },
];

// portuguese-guard:begin pt-BR part of the bilingual module (decision 2 of #741): the pt-BR help page
const ptBR: readonly HelpSection[] = [
  {
    id: 'concept',
    title: 'O que é uma especialização',
    blocks: [
      {
        kind: 'p',
        text: 'Uma especialização é um arquivo JSON que define camadas obrigatórias e os tipos de anotação que podem ser criados nelas. Ex: a SDUI traz a camada Componentes (Button, Input…) e a camada Eventos (onClick, onHold…). Ao criar um Button, as chaves já vêm definidas e só falta preencher os valores.',
      },
      {
        kind: 'list',
        items: [
          'Um projeto pode aplicar várias especializações, a qualquer momento (botão Especializações).',
          'Uma especialização não cita outra pelo nome. A ligação entre elas é feita por referências fortes (tipo ref), que escolhem os alvos por etiquetas.',
          'Camadas da especialização só aceitam anotações tipadas, sem chaves extras. Camadas criadas por você continuam livres.',
          'A especialização aplicada é copiada para specs/<id>.json dentro do projeto, que fica autocontido.',
          'A formatVersion 12 acrescenta três passos de migração dos papéis em migrations: rename-role, remove-role e set-role (seções "Contrato de versão" e "Papéis no vínculo (childRoles)"). Tirar um papel de childRoles passa a ser quebra, e só sobe para a 12 quem declara um desses passos. As versões 1 a 11 continuam aceitas.',
          'A formatVersion 13 deixa allowedChildren listar tipos da camada do próprio dono: a cláusula { layer } da própria camada e o id de um tipo da mesma camada, inclusive o do próprio tipo (seção "Filhos por camada e grupo"). Assim um evento pode ser dono de outros eventos, cada filho no papel em que se liga. Só sobe para a 13 quem usa isso; as versões 1 a 12 continuam aceitas, e a cláusula da própria camada numa versão anterior é o erro de sempre: filhos devem estar em outra camada.',
          'A formatVersion 14 deixa o accepts de um campo ou coluna ref listar anotações inteiras como alvo, em accepts.annotations: ids de tipo ou cláusulas { layer, groups } da mesma especialização, com a sintaxe de allowedChildren (seção "Referências e etiquetas"). Só sobe para a 14 quem usa isso; as versões 1 a 13 continuam aceitas, e a chave numa versão anterior é o erro só é permitido com formatVersion 14.',
          'A formatVersion 15 acrescenta quatro recursos opcionais: tokens na raiz, os valores de design com nome, simples ou por modo (seção "Tokens de design"); icons na raiz, o arquivo de ícones do pacote (seção "Conjunto de ícones"); structural no tipo de anotação, o tipo que agrupa e não desenha (seção "Formato do arquivo"); e kind em origins, que escolhe a origem tree (padrão) ou measured (seção "Origens (sources)"). Só sobe para a 15 quem usa algum deles; as versões 1 a 14 continuam aceitas, e a chave numa versão anterior é o erro só é permitido com formatVersion 15.',
          'A formatVersion 16 acrescenta fábricas de chamada, formatos e caminhos de parâmetro no code de cada plataforma e em cada caso de variants: calls (a fábrica de um argumento aninhado) e formats (o molde do valor, como {value}.dp); o valor de params também pode ser um caminho (colors.containerColor) ou posicional (#0) (seção "Calls, formatos e caminhos de parâmetro"). Ela também trouxe a ficha de assinatura (signature, ignore, fieldModels), aceita de 16 a 44 e nunca lida; a partir da 45 é erro. Só quem usa calls, formats ou um caminho ou posicional em params sobe para a 16; as versões 1 a 15 continuam aceitas, e a chave numa versão anterior é o erro de sempre só é permitido com formatVersion 16.',
          'A formatVersion 17 acrescenta os slots nomeados: slots no tipo (id, name, description, accepts e max, uma entrada por slot do componente) e slots no code de cada plataforma e de cada caso de variants (id do slot → nome do parâmetro), que a ficha de assinatura confere (seção "Slots do tipo (slots)"). Só sobe para a 17 quem usa algum deles; as versões 1 a 16 continuam aceitas, e a chave numa versão anterior é o erro só é permitido com formatVersion 17.',
          'A formatVersion 18 acrescenta a acessibilidade: accessibility na raiz (touchTarget, a área mínima de toque em unidades do componente) e no tipo (role, label, touchTarget e parts), que a auditoria lê para apontar a pendência accessible-label-missing e os avisos touch-target-small e touch-target-overlap (seção "Acessibilidade (accessibility)"). Só sobe para a 18 quem a usa; as versões 1 a 17 continuam aceitas, e a chave numa versão anterior é o erro só é permitido com formatVersion 18.',
          'A formatVersion 19 acrescenta o passo de migração copy-field: em migrations, copia o valor de um campo (ou de uma coluna de table) para outro, só nas anotações que casam com when, para que a atualização de uma biblioteca possa dividir um campo em dois sem perder valores (seção "Contrato de versão"). O from guarda o valor, o to só é preenchido quando vazio e nunca há perda. Ele não cobre nenhuma quebra. Só sobe para a 19 quem declara o passo. As versões 1 a 18 continuam aceitas.',
          'A formatVersion 20 acrescenta os formatos de arquivo: fileFormats na raiz, a lista de formatos de arquivo que a especialização lê e escreve, cada um tratado por um plugin, um arquivo .js do pacote (seção "Biblioteca: o pacote"). Ela faz da especialização um pacote. A chave fica fora do contrato de versão: incluir, mudar ou tirar um formato não pede subir a versão nem migração. Antes da 20 o erro é só é permitido com formatVersion 20, em fileFormats. Só sobe para a 20 quem declara fileFormats. As versões 1 a 19 continuam aceitas, e origins continua como era.',
          'A formatVersion 21 acrescenta as classes de container: containerClasses na raiz (conjuntos nomeados de classes, calculados pelo tamanho do container ou escolhidos por container), classes num tamanho pronto (a escolha que o tamanho carrega) e appliesIn no tipo (as classes para as quais o tipo serve), seções "Containers (tamanhos prontos)" e "Onde o tipo se aplica"; acrescenta também documents na raiz (os documentos gerais da biblioteca: id, name e doc, um .md do pacote ou { repo, path } de docRepos), seção "Documentos da biblioteca (formatVersion 21)"; e accessibility.variants no tipo (um campo enum do tipo escolhe o papel e/ou o rótulo por opção, como o code.variants: um chip de filtro é checkbox e um chip de ação é button; a auditoria, as Incompletas, os Detalhes e o get_code_hints seguem o caso), seção "Acessibilidade (accessibility)". Só a especialização que as usa sobe para a 21; as versões 1 a 20 continuam aceitas.',
          'A formatVersion 22 torna as sources dados simples: o plugin de um formato de arquivo (fileFormats) substitui as origins. origins na raiz e system com file num exemplo do tipo são recusados (só é permitido até a formatVersion 21); path numa origem de campo ou coluna e slot e ignore numa origem de tipo valem para qualquer system, como dados que os plugins leem (o núcleo só confere a forma); uma origem de campo ou coluna precisa de name ou path; nenhum system é executável. Só a especialização que declara a formatVersion 22 recebe essas regras; as versões 1 a 21 continuam aceitas sem alteração.',
          'A formatVersion 23 acrescenta valores com nome aos tokens: axes (vários eixos de modo independentes), aliases ({ "$token": "nome" }), valores compostos (um objeto de campos com nome), valores por eixo ({ "$axis": "theme", … }) e o envoltório { "$value": … } com $description, $group e $notices; e, em suggestions, o item { "$tokens": "<grupo>" }, que se expande nos textos dos tokens de um grupo (seções "Tokens de design" e "Sugestões"). Só a especialização que declara a formatVersion 23 recebe essas regras; as versões 1 a 22 continuam aceitas sem alteração, e uma biblioteca de 15 a 22 passa para a 23 sem alterações.',
          'A formatVersion 24 acrescenta codeOnly: true em um campo (chave do tipo), uma propriedade deliberadamente não visual (uma máscara ou um tipo de teclado que só o código usa). O validador da biblioteca não avisa que o desenho deixa o campo de fora (campo que o desenho não usa) e avisa se o desenho o usa. As versões 1 a 23 continuam aceitas sem alteração; acrescentar ou remover codeOnly é aditivo no contrato de versão.',
          'A formatVersion 25 acrescenta decorative: true no tipo de anotação, cuja instância é uma marcação decorativa: ela desenha algo no próprio espaço (uma moldura, um colchete, um divisor) e é filha como qualquer marcação, nunca pai (seção "Tipo decorativo"). As versões 1 a 24 continuam aceitas sem alteração; acrescentar ou remover decorative é aditivo no contrato de versão.',
          'A formatVersion 26 acrescenta except numa cláusula do accepts de um slot: { "layer": "actions", "except": ["scroll"] } pega os tipos da camada (ou dos seus grupos) menos os listados, e assim um slot aceita uma camada inteira menos alguns tipos (seção "Filhos por camada e grupo"). Muda só o que o slot aceita: outro item da mesma lista accepts ainda pode citar um tipo excluído, e allowedChildren e accepts.annotations continuam recusando a chave. As versões 1 a 25 continuam aceitas sem alteração; except fica fora do contrato de versão. Um tipo também pode declarar fieldGroups, um campo pode citar um com group, e um campo ou um grupo pode ter visibleWhen: as três chaves mudam só o que o painel de Detalhes mostra (seção "Formato do arquivo"). Só é preciso subir para 26 quando a biblioteca as declara; elas ficam fora do contrato de versão.',
          'A formatVersion 28 acrescenta completion em campo ou coluna string: regras que escolhem a lista de sugestões pelo texto antes do cursor, com um padrão (um subconjunto seguro de expressões regulares) cujo último grupo de captura é o prefixo digitado, uma lista items ou um mapa de listas e um modelo insert (seção "Sugestões"). Ele nunca restringe o valor. As versões 1 a 27 continuam aceitas sem alteração; só a especialização que declara completion precisa da 28, e a chave fica fora do contrato de versões.',
          'A formatVersion 29 acrescenta a seção design na raiz (as regras de design da biblioteca: escala de espaçamento e margem da tela, papéis de tipografia, ações primárias e regras, próprias ou que mudam uma regra genérica com um motivo) e topics em um documento da biblioteca (os tópicos de design que ele cobre), seção "Biblioteca: o pacote". As duas ficam como escritas e fora do contrato de versões. As versões 1 a 28 continuam aceitas sem alteração; só a especialização que as declara precisa da 29, e um app ou MCP anterior à 29 a lê como uma versão mais nova e não a aplica.',
          'A formatVersion 30 acrescenta usage no tipo de anotação: quando usá-lo (when), quando não (whenNot), os outros nomes pelos quais as pessoas o pedem (aliases), o seu destaque (emphasis) e os tipos com que ele é confundido (related), seção "Onde o tipo se aplica". Fica como escrito e fora do contrato de versões, e um tipo sem ele nunca é erro nem aviso. As versões 1 a 29 continuam aceitas sem alteração; só a especialização que o declara precisa da 30, e um app ou MCP anterior à 30 a lê como uma versão mais nova e não a aplica.',
          'A formatVersion 36 acrescenta arrows no tipo de anotação: { line?: "solid" | "dashed", end?: "arrow" | "dot" | "none" } diz como são desenhadas as setas que saem de uma marcação do tipo ou chegam a ela (corpo tracejado, um ponto na ponta ou sem ponta; seção "Tipo flutuante"). As versões anteriores continuam aceitas sem alteração; só uma especialização que declara arrows precisa da 36 (antes dela o erro é só é permitido com formatVersion 36, no caminho do tipo). É só desenho: fica fora do contrato de versão.',
          'A formatVersion 38 acrescenta a seção livre da página do componente no Catálogo: notes em um tipo (um .md do pacote), o id notes em catalogPage.sections e catalogPage.notesTitle (veja Biblioteca: o pacote). As versões 1 a 37 continuam aceitas sem alteração; só uma especialização que declara um deles precisa da 38 (antes dela o erro é só é permitido com formatVersion 38, nessa chave), e os três ficam fora do contrato de versões.',
          'A formatVersion 39 acrescenta o tipo de campo person e mentions: um campo de primeiro nível de type "person" guarda o e-mail de uma pessoa (uma lista de e-mails distintos com multiple: true), e um campo string de primeiro nível pode declarar mentions: true para que o texto cite pessoas, escrito @[email]. As versões 1 a 38 continuam aceitas sem alteração; só quem declara um dos dois precisa da 39, e cada chave numa versão anterior é o erro only allowed with formatVersion 39, na chave. Um campo person opcional novo é aditivo; transformar um campo em person, ou mudar multiple, é uma quebra field-type; mentions fica fora do contrato de versão.',
          'A formatVersion 48 acrescenta suggestions em números: um campo number, uma coluna ou um campo interno de um object lista valores comuns (seção "Sugestões"). As versões 1 a 47 continuam aceitas sem alteração; numa versão anterior a chave é o erro só é permitido com formatVersion 48. Fica fora do contrato de versão.',
          'A formatVersion 45 remove as fichas de assinatura: signature e ignore numa entrada de code ou num caso de variants, fieldModels na raiz e signature numa origem de tipo são o erro só é permitido até formatVersion 44, no caminho de cada um (ignore numa origem de tipo continua, dados para os plugins de formato de arquivo). As versões 16 a 44 ainda aceitam essas chaves, mas nada lê nem confere uma ficha. calls, formats e params por caminho ou por posição continuam. Acrescenta também null num caso de variants: uma entrada de params ou slots com o valor null remove a entrada da base daquela chave do code resolvido (null na base, antes da 45 ou para uma chave que a base não declara é erro no caminho; só é permitido com formatVersion 45, null só remove uma chave que a base declara). As versões 1 a 44 continuam aceitas sem alteração.',
          'A formatVersion 40 acrescenta o visual de seta de um tipo de relação: arrows vale em um tipo que se aplica a setas (só de seta ou os dois) e diz como é desenhada cada seta que leva uma anotação do tipo, e ganha start (o marcador na ponta from), os marcadores open-arrow, hollow-triangle, diamond e hollow-diamond, color (#RRGGBB ou { "$token": "<nome>" }, um token de cor da especialização, lido no modo de desenho da seta) e variants (um campo enum do tipo escolhe o visual por anotação; seção "Tipo flutuante"). Acrescenta também inlineFormats na raiz, os formatos de texto inline de uma biblioteca (veja a seção sobre formatos de texto inline). As versões 1 a 39 continuam aceitas sem alteração; cada chave ou valor novo em uma versão anterior é o erro só é permitido com formatVersion 40, no próprio caminho. É só desenho: fica fora do contrato de versão.',
          'A formatVersion 37 acrescenta o escopo marking de um formato de arquivo: scope "marking" numa entrada de fileFormats (ao lado de project e container) faz o formato exportar uma marcação e as suas descendentes. O plugin recebe format.scope "marking" e target { container, marking } (a ref da própria marcação e a do seu container; container é null para uma marcação no canvas), e a entrada lista só essa marcação, as descendentes, as anotações que elas guardam e as setas que partem de dentro da subárvore; a própria marcação tem parent null. As versões 1 a 36 continuam aceitas sem alteração; antes da 37 scope "marking" é o erro só é permitido com formatVersion 37, em fileFormats[i].scope.',
          'A formatVersion 35 acrescenta o campo object: type "object" com fields guarda um objeto aninhado de campos internos (uma propriedade composta ou polimórfica), no primeiro nível, dentro de outro object e como coluna de table, sob um limite de 4 níveis compartilhado com as tabelas (o campo de primeiro nível é o nível 1). As versões 1 a 34 continuam aceitas sem alteração; antes da 35 o erro é só é permitido com formatVersion 35, no seu type. Um quinto nível é o erro a field nests at most 4 levels of tables and objects; the top-level field is level 1.',
          'A formatVersion 34 acrescenta tabelas aninhadas: uma coluna de um campo table pode ser ela mesma type "table" (uma lista de objetos de linha, com columns próprias não vazias, chaves únicas, e rowLabel e tags como numa tabela de primeiro nível), até 4 níveis (a tabela de primeiro nível é o nível 1). As versões 1 a 33 continuam aceitas sem alteração; antes da 34 o erro é só é permitido com formatVersion 34, no tipo da coluna. Um quinto nível é o erro a table nests at most 4 levels; the top-level table is level 1.',
          'A formatVersion 33 acrescenta catalogPage na raiz: quais seções a página do componente no Catálogo mostra, em que ordem, e quais partes opcionais do cabeçalho aparecem (veja Biblioteca: o pacote). As versões 1 a 32 continuam aceitas sem alteração; só uma especialização que declara catalogPage precisa da 33 (antes dela o erro é só é permitido com formatVersion 33, em catalogPage), e a chave fica fora do contrato de versões. Um app ou MCP anterior à 33 lê o arquivo como uma versão mais nova e não o aplica.',
          'A formatVersion 32 acrescenta patterns na raiz: os padrões de tela de uma biblioteca, cada um um arquivo de padrão do pacote com um nome, quando serve, quando não serve, os outros nomes pelos quais as pessoas o pedem e as classes de container para as quais ele serve, seção "Biblioteca: o pacote". Fica como escrito e fora do contrato de versões, e uma biblioteca sem ele nunca é erro nem aviso. As versões 1 a 31 continuam aceitas sem alteração; só a especialização que o declara precisa da 32, e um app ou MCP anterior à 32 a lê como uma versão mais nova e não a aplica.',
          'A formatVersion 31 acrescenta os tipos de campo color e icon (um texto #RRGGBB e o nome de um ícone do conjunto da biblioteca), appearance em um campo (true: ligado em um estilo, false: copiado) e styles no tipo de anotação (aparências de exemplo nomeadas do tipo), seções "Formato do arquivo" e "Onde o tipo se aplica". appearance e styles ficam como escritos e fora do contrato de versões; mudar um campo para ou de color ou icon é uma alteração de tipo, uma quebra como qualquer outra. As versões 1 a 30 continuam aceitas sem alteração; só a especialização que usa algum deles precisa da 31, e um app ou MCP anterior à 31 a lê como uma versão mais nova e não a aplica.',
          'A formatVersion 27 acrescenta touchTarget.spacing, na raiz e no tipo: a adesão ao espaçamento da WCAG 2.5.8. Com spacing: true, uma área de toque visual menor que o mínimo passa quando um círculo do lado do mínimo, centrado nela, não toca nenhum vizinho (seção "Acessibilidade (accessibility)"). spacing exige mode visual e width igual a height; false é o mesmo que não ter a chave. As versões 1 a 26 continuam aceitas sem alteração; só uma especialização que declara spacing precisa da 27, e a chave fica fora do contrato de versões.',
          'A formatVersion 24 também acrescenta o passo de migração add-field: um campo que a biblioteca tinha removido e traz de volta (com outro significado) é declarado com remove-field em uma migração e add-field em outra posterior, e cada versão é conferida com os seus próprios campos. Ele não cobre nenhuma quebra e não move valor. As versões 1 a 23 continuam aceitas.',
          'A formatVersion 4 acrescenta a biblioteca: componentes que desenham os tipos, documentos, exemplos, fontes, origens executáveis e o contrato de versão (seções "Biblioteca: o pacote", "Contrato de versão" e "Validação da biblioteca").',
          'A formatVersion 5 é a 4 mais o repo nas plataformas: o repositório da biblioteca em cada plataforma, de onde vêm o link e a revisão do arquivo de cada symbol (seção "Plataformas e code").',
          'A formatVersion 6 é a 5 mais containers: os tamanhos prontos que o diálogo Novo container oferece quando a especialização está aplicada (seção "Containers (tamanhos prontos)"). O núcleo só tem Personalizado e Tamanho da seleção; as versões 1 a 5 continuam aceitas.',
          'A formatVersion 7 é a 6 mais floating no tipo de anotação (o tipo cuja instância é uma marcação flutuante, um comentário solto sobre o canvas: seção "Tipo flutuante"), appliesTo no tipo (onde a anotação se aplica: marcação, seta ou ambas: seção "Onde o tipo se aplica") e ref como tipo de coluna de table (uma lista de referências como dado). As versões 1 a 6 continuam aceitas.',
          'A formatVersion 8 acrescenta `suggestions` em campo e coluna `string` (vocabulário sugerido ao digitar, sem restringir o valor) e `linkedRef` (liga o texto a um campo/coluna `ref` do mesmo tipo/tabela: a lista de sugestões também mostra os alvos mapeados que esse `ref` aceita).',
          'A formatVersion 9 acrescenta `variants` na entrada de `code`: um campo enum do tipo escolhe a variante do código (em Compose, `Button`, `OutlinedButton` ou `TextButton`), que troca symbol, path e notes e soma params e values (seção "Plataformas e code"). As versões 1 a 8 continuam aceitas.',
          'A formatVersion 10 acrescenta `notices` no tipo, no campo e na coluna de table: avisos curtos (pendente, obsoleto, diverge, removido) que só informam, sem impedir nada (seção "Avisos (notices)"). As versões 1 a 9 continuam aceitas.',
          'A formatVersion 11 acrescenta três recursos opcionais: allowedChildren com cláusula { layer, groups } e os groups da camada e do tipo (seção "Filhos por camada e grupo"); childRoles e childRolesLabel no dono, os papéis em que um filho se liga a ele (seção "Papéis no vínculo (childRoles)"); e docRepos na raiz com o doc do tipo como objeto { repo, path }, um documento em repositório externo (seção "Documento em repositório externo (docRepos)"). As versões 1 a 10 continuam aceitas.',
        ],
      },
    ],
  },
  {
    id: 'format',
    title: 'Formato do arquivo',
    blocks: [
      {
        kind: 'p',
        text: 'Na raiz: format (sempre "mapping-spec"), formatVersion (1 a 48), id, name e version (inteiro ≥ 1) são obrigatórios; description, platforms (com repo na versão 5), containers (a partir da versão 6), containerClasses e documents (a partir da versão 21; topics em um documento a partir da versão 29), design (a partir da versão 29), usage em um tipo (a partir da versão 30), styles em um tipo e appearance em um campo (a partir da versão 31), patterns (a partir da versão 32), catalogPage (a partir da versão 33), tabelas aninhadas (a partir da versão 34), inlineFormats (a partir da versão 40), campos object (a partir da versão 35), o escopo marking de um formato de arquivo (a partir da versão 37), notes em um tipo e notesTitle em catalogPage (a partir da versão 38), docRepos (a partir da versão 11) e, a partir da versão 4, fonts, origins e migrations são opcionais. Cada camada tem id (único), name, color (#RRGGBB) e annotationTypes, e, a partir da versão 11, groups opcional.',
      },
      { kind: 'p', text: 'Tipo de anotação (annotationTypes):' },
      {
        kind: 'terms',
        items: [
          { term: 'id', text: 'Obrigatório. Único na especialização inteira.' },
          { term: 'name', text: 'Obrigatório. Nome exibido (ex: "Button").' },
          { term: 'description', text: 'Texto de ajuda.' },
          {
            term: 'labelField',
            text: 'Chave de um campo string cujo valor é o rótulo da instância quando o nome da anotação está vazio.',
          },
          {
            term: 'requiresOwner',
            text: 'Padrão false. A anotação precisa ter exatamente um dono.',
          },
          {
            term: 'allowedChildren',
            text: 'Os tipos que podem ser vinculados a este: ids de tipo e, a partir da formatVersion 11, cláusulas { layer, groups } (seção "Filhos por camada e grupo").',
          },
          {
            term: 'groups',
            text: 'Opcional (formatVersion 11). Ids dos grupos da própria camada a que o tipo pertence (seção "Filhos por camada e grupo").',
          },
          {
            term: 'childRoles',
            text: 'Opcional (formatVersion 11). Os papéis em que um filho se liga a este tipo (seção "Papéis no vínculo (childRoles)").',
          },
          {
            term: 'childRolesLabel',
            text: 'Opcional (formatVersion 11). O nome do seletor de papel, com childRoles; sem ele, "Papel".',
          },
          { term: 'fields', text: 'Obrigatório. Lista de campos (pode ser vazia).' },
          {
            term: 'code',
            text: 'Opcional (formatVersion 2). Como se cria uma instância do tipo em cada plataforma declarada.',
          },
          {
            term: 'component',
            text: 'Opcional (formatVersion 4). Caminho do arquivo .json do componente que desenha o tipo.',
          },
          {
            term: 'doc',
            text: 'Opcional (formatVersion 4). Caminho do documento .md do tipo; na formatVersion 11, também { repo, path }, um documento em repositório externo (seção "Documento em repositório externo (docRepos)").',
          },
          {
            term: 'examples',
            text: 'Opcional (formatVersion 4). Exemplos nomeados: valores dos campos do tipo ou o JSON de um sistema externo.',
          },
          {
            term: 'floating',
            text: 'Opcional (formatVersion 7). Padrão false. A instância é uma marcação flutuante (seção "Tipo flutuante").',
          },
          {
            term: 'fieldGroups',
            text: 'Opcional (formatVersion 26). Grupos nomeados que dobram os campos do tipo no painel de Detalhes: [{ id, name, description?, visibleWhen? }], id [a-z0-9-]+ e único no tipo.',
          },
          {
            term: 'arrows',
            text: 'Opcional (formatVersion 36; 40 em um tipo que se aplica a setas). { line?, start?, end?, color?, variants? }: como são desenhadas as setas que tocam as marcações do tipo, ou que levam uma anotação dele (seção "Tipo flutuante").',
          },
          {
            term: 'decorative',
            text: 'Opcional (formatVersion 25). Padrão false. A instância é uma marcação decorativa: filha como qualquer marcação, nunca pai (seção "Tipo decorativo"). Não junto com floating ou structural, nem em um tipo só de seta.',
          },
          {
            term: 'appliesTo',
            text: 'Opcional (formatVersion 7). Lista de "marking" e/ou "arrow"; o padrão é ["marking"]. Diz a que a anotação se aplica (seção "Onde o tipo se aplica").',
          },
          {
            term: 'structural',
            text: 'Opcional (formatVersion 15). Padrão false. true: o tipo agrupa e não desenha (sem component); a marcação não mostra o nome e o contorno só aparece com o mouse ou selecionada.',
          },
        ],
      },
      { kind: 'p', text: 'Campo (fields):' },
      {
        kind: 'terms',
        items: [
          {
            term: 'key',
            text: 'Obrigatório. Chave gravada no JSON: [A-Za-z0-9_], sem começar com _ (reservado). Única no tipo.',
          },
          { term: 'label', text: 'Rótulo exibido (pode ter acentos). Padrão: a key.' },
          {
            term: 'type',
            text: 'Obrigatório: string, number, date, enum, person (a partir da formatVersion 39), table, object (a partir da formatVersion 35) ou ref.',
          },
          {
            term: 'required',
            text: 'Padrão false. Vazio é permitido ao salvar, mas a anotação fica incompleta.',
          },
          {
            term: 'default',
            text: 'Valor inicial, válido para o tipo. Não existe para table nem ref.',
          },
          { term: 'options', text: 'Só enum: lista não vazia de strings únicas.' },
          {
            term: 'mentions',
            text: 'Só string, só campos de primeiro nível. A partir da formatVersion 39. true ou false (padrão false): o texto pode citar pessoas, escrito @[email]. Em coluna de table, em outro tipo de campo ou numa versão anterior é erro. Fora do contrato de versão.',
          },
          {
            term: 'multiple',
            text: 'Só person. A partir da formatVersion 39. true: o valor é uma lista de e-mails distintos em vez de um e-mail. Mudá-lo entre versões é uma quebra field-type.',
          },
          {
            term: 'columns',
            text: 'Só table: campos simples (string, number, date ou enum) e, a partir da formatVersion 7, ref (com accepts, como um campo ref; a célula é uma referência e não desenha seta). A partir da formatVersion 34 uma coluna pode ser ela mesma uma table, até 4 níveis.',
          },
          {
            term: 'fields',
            text: 'Só object (a partir da formatVersion 35): os campos internos do objeto, não vazios, com chaves únicas; um campo interno segue as regras do seu tipo e aceita visibleWhen entre os irmãos do mesmo objeto (required com visibleWhen vale só enquanto visível). O objeto recusa required, default, options, accepts, tags e rowLabel; um campo interno recusa group, codeOnly e appearance (só é válido em um campo de primeiro nível). Objetos e tabelas aninham no máximo 4 níveis juntos.',
          },
          {
            term: 'tags',
            text: 'Etiquetas ([a-z0-9-]+) que tornam o campo alvo de referências. Em table, cada linha vira um alvo.',
          },
          {
            term: 'rowLabel',
            text: 'Obrigatório em table com tags: coluna string que nomeia cada linha.',
          },
          {
            term: 'accepts',
            text: 'Só ref: { "tags": [...], "free": true|false, "annotations": [...] }. Precisa de pelo menos uma etiqueta, free: true ou annotations (a partir da formatVersion 14).',
          },
          { term: 'description', text: 'Texto de ajuda exibido no editor.' },
          {
            term: 'appearance',
            text: 'Opcional (a partir da formatVersion 31), só em campos do primeiro nível: true marca o campo como ligado em um estilo, false como copiado. Sem ela o tipo decide: enum, number, color e icon são ligados; string, date e table são copiados; um ref nunca entra em um estilo. Em um campo ref e em uma coluna de table é um erro.',
          },
          {
            term: 'codeOnly',
            text: 'Opcional (a partir da formatVersion 24), só em campos do tipo: true marca uma propriedade deliberadamente não visual. O validador da biblioteca não avisa que o desenho a deixa de fora e avisa se o desenho a usa. false é o mesmo que não ter a chave. Em coluna de table é erro.',
          },
          {
            term: 'group',
            text: 'Opcional (a partir da formatVersion 26), só em campos do tipo: o id de um dos fieldGroups do tipo; o campo aparece dentro desse grupo. Em coluna de table o erro é só é válido em um campo.',
          },
          {
            term: 'visibleWhen',
            text: 'Opcional (a partir da formatVersion 26), só em campos do tipo: { "<key>": valor | [valores] }, não vazio; o campo só aparece quando a condição vale. Não junto com required: true. Em coluna de table o erro é só é válido em um campo.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'Grupos de campos e exibição condicional (formatVersion 26): fieldGroups no tipo, group em um campo do tipo e visibleWhen em um campo do tipo ou em um grupo mudam só o que o painel de Detalhes mostra. Cada chave de visibleWhen é um campo enum, string ou number do mesmo tipo, nunca o próprio campo, e a condição de um grupo não pode citar um campo desse grupo; uma lista vale por qualquer um dos valores e várias chaves valem todas juntas. A condição lê o valor guardado (um valor ausente ou null lê o default do campo; sem default, não casa com nada) e nunca a visibilidade do outro campo, então uma cascata lista toda chave que importa. Um campo dentro de um grupo com condição só aparece quando as duas valem. required: true em um campo que pode ficar oculto é erro, porque ocultar nunca deixa uma anotação incompleta. Um campo oculto mantém o dado na anotação e no mapping.json; a validação, as pendências, as leituras do MCP, o get_code_hints, o desenho e o visualizador ignoram as três chaves. Um grupo é um subtítulo recolhível na posição do seu primeiro campo e um grupo com todos os campos ocultos fica de fora. Campos cujas condições dependem umas das outras aparecem todos quando todos ficariam ocultos, e a validação avisa condition-cycle. A partir da formatVersion 41 um visibleWhen de um campo do tipo ou de um grupo também aceita $any (uma lista não vazia de condições, qualquer uma delas vale; um item é uma condição como as outras e não tem $any próprio) e $style (true vale quando a anotação tem um estilo do projeto, false quando não tem); nenhuma das duas vale no visibleWhen de um campo interno de um object, e abaixo da formatVersion 41 cada uma é só é permitido com formatVersion 41 no seu próprio caminho.',
      },
      {
        kind: 'p',
        text: 'Aparência (formatVersion 31): um projeto pode guardar estilos nomeados de um tipo, um conjunto de valores dos campos que formam o seu visual. appearance em um campo do primeiro nível diz se o campo é ligado em um estilo (uma alteração posterior no estilo chega a toda instância que o usa) ou copiado (a instância recebe o valor uma vez). É um erro em um campo ref e em uma coluna de table, e uma table marcada true é ligada inteira. O campo color guarda texto #RRGGBB; o campo icon guarda o nome de um ícone do conjunto da biblioteca (ou <pacote>:<nome> para um pacote do projeto, depois), e o seu default só pode ser um nome da biblioteca.',
      },
      { kind: 'code', code: APPEARANCE_EXCERPT },
    ],
  },
  {
    id: 'values',
    title: 'Tipos de valor',
    blocks: [
      {
        kind: 'terms',
        items: [
          {
            term: 'string',
            text: 'Texto. A partir da formatVersion 41 um campo string do tipo pode ter placeholder, a dica mostrada enquanto o campo está vazio (texto não vazio; em coluna de table ou em campo interno de um object o erro é só é válido em um campo do tipo, em outro tipo é só é válido em um campo string).',
          },
          { term: 'number', text: 'Número, inteiro ou decimal.' },
          { term: 'date', text: 'Data ISO AAAA-MM-DD.' },
          {
            term: 'color',
            text: 'A partir da formatVersion 31. Texto #RRGGBB (o editor escreve em maiúsculas). Aceita default e vale também como tipo de coluna de table. A partir da formatVersion 41 swatches lista a paleta que o seletor oferece primeiro: de 1 a 24 cores #RRGGBB distintas, só em campo ou coluna color.',
          },
          {
            term: 'icon',
            text: 'A partir da formatVersion 31. O nome de um ícone do conjunto da biblioteca, ou <pacote>:<nome> para um pacote do projeto. O seu default só pode ser um nome da biblioteca; vale também como tipo de coluna de table. Um nome que não existe em lugar nenhum desenha o marcador com o aviso de ícone desconhecido.',
          },
          {
            term: 'person',
            text: 'A partir da formatVersion 39. O e-mail de uma pessoa: algo@algo, sem espaço, sem segundo @ e sem colchete, guardado como foi escrito e comparado normalizado. Com multiple: true, uma lista de e-mails sem dois iguais depois de normalizar. Vazio é null, "" ou []. O endereço não precisa estar entre as pessoas do projeto. Só campos de primeiro nível; sem default, suggestions, completion, linkedRef, mentions nem tags.',
          },
          {
            term: 'enum',
            text: 'Uma das options. Booleanos são enum (ex: ["sim", "não"]).',
          },
          {
            term: 'table',
            text: 'Lista de linhas; cada linha tem as chaves das columns e um _id interno.',
          },
          {
            term: 'ref',
            text: 'Referência forte a uma tupla de outra anotação. O valor do campo é a referência.',
          },
        ],
      },
    ],
  },
  {
    id: 'suggestions',
    title: 'Sugestões',
    blocks: [
      {
        kind: 'p',
        text: 'A formatVersion 8 deixa um campo string (ou uma coluna string de uma table) oferecer um vocabulário sugerido com suggestions: ao digitar, a pessoa vê as sugestões que combinam com a palavra sob o cursor. suggestions não restringe o valor: qualquer texto continua aceito. Para um conjunto fechado de valores use enum.',
      },
      { kind: 'code', code: SUGGESTIONS_FIELD_EXCERPT },
      {
        kind: 'p',
        text: 'A partir da formatVersion 23 um item de suggestions pode ser { "$tokens": "<grupo>" }: ele se expande, quando a especialização é lida, nos textos dos tokens desse grupo ($group do envoltório, seção "Tokens de design"), na ordem do arquivo.',
      },
      { kind: 'code', code: SUGGESTIONS_TOKENS_EXCERPT },
      {
        kind: 'p',
        text: 'A partir da formatVersion 48 um campo number, uma coluna number de uma table (em qualquer nível) e um campo interno number de um object também aceitam suggestions: de 1 a 200 números finitos e distintos, oferecidos na ordem escrita. Qualquer outro item é erro no item, a lista nunca restringe o valor e fica fora do contrato de versão.',
      },
      { kind: 'code', code: SUGGESTIONS_NUMBER_EXCERPT },
      {
        kind: 'p',
        text: 'A formatVersion 28 acrescenta completion para texto aberto estruturado (HTML, uma expressão), em que a lista certa depende do que vem antes da palavra: depois de < as tags, depois de <a os atributos de a, depois de class=" as classes. completion é { "rules": [...] }: as regras são tentadas em ordem e a primeira cujo padrão after combina com o texto antes do cursor dá a lista; o último grupo de captura do padrão é o prefixo digitado. Não restringe o valor.',
      },
      { kind: 'code', code: COMPLETION_EXCERPT },
      {
        kind: 'list',
        items: [
          'after: de 1 a 200 caracteres, um subconjunto das expressões regulares do JavaScript com a flag u (grupos, classes, quantificadores até 100, ^ $ \\b \\B); sem referência de volta, lookahead, lookbehind nem flags. Precisa de um grupo de captura. Enxerga as últimas 500 unidades UTF-16 antes do cursor e o casamento precisa terminar no cursor. O casador é linear, então nenhum padrão pode travar o editor.',
          'items: uma lista (textos e itens { "$tokens": "<grupo>" }, com as regras de suggestions) ou um mapa de listas escolhido por itemsBy, o nome de um grupo nomeado de after: o valor do grupo escolhe a chave pelo texto exato, a chave * é a lista genérica e vem depois da lista da chave (repetidos descartados).',
          'insert: o modelo do que a escolha escreve, $item por padrão; $0 é onde o cursor termina (no máximo uma vez) e $$ é um $ literal. Sem quebra de linha. Digitar <d e escolher div com "$item>$0</$item>" escreve <div></div> com o cursor depois de <div>.',
          'Junto com suggestions ou linkedRef: enquanto uma regra casa, a lista vem só dela; quando nenhuma casa, o campo se comporta como antes. Os erros são os da seção "Regras de validação". completion fica fora do contrato de versão.',
        ],
      },
      {
        kind: 'list',
        items: [
          'suggestions de um string: lista não vazia, de até 200 itens, de textos únicos, não vazios e sem espaço nas pontas (um number tem a própria lista de números, formatVersion 48).',
          'A expansão deixa de fora os tokens com aviso deprecated ou removed, descarta textos repetidos (vale o primeiro) e aplica o limite de 200 depois de expandir. A especialização lida carrega a lista simples de textos; o arquivo guarda o item.',
          'Erros no caminho do item: só é permitido com formatVersion 23, no token in group "x" e the token "<name>" of group "x" is not fixed text (um número, um composto ou um valor que varia por eixo).',
          'O item $tokens e os tokens que ele lê ficam fora do contrato de versão.',
        ],
      },
    ],
  },
  {
    id: 'relations',
    title: 'Relações entre anotações',
    blocks: [
      { kind: 'p', text: 'Valem sempre dentro da mesma especialização.' },
      {
        kind: 'list',
        items: [
          'allowedChildren: tipos que podem ser vinculados a este (ex: um Button aceita onClick e onHold). Um dono pode ter vários filhos, inclusive do mesmo tipo. Os filhos ficam em outra camada (a partir da formatVersion 13, também na mesma camada do dono, quando a especialização declara). A partir da formatVersion 11, um item também pode ser uma cláusula que cobre uma camada ou os grupos dela (seção "Filhos por camada e grupo").',
          'requiresOwner: true: a anotação precisa de exatamente um dono, de um tipo que a liste em allowedChildren (por id ou pela cláusula que a cobre). Ex: um evento sem componente não faz sentido.',
          'childRoles (formatVersion 11): quando o mesmo tipo de filho se liga a pontos diferentes do dono, o ponto é um papel do vínculo (seção "Papéis no vínculo (childRoles)").',
          'No editor do dono aparecem botões "+ filho" (ex: "+ onClick") que criam a anotação já vinculada.',
        ],
      },
    ],
  },
  {
    id: 'children',
    title: 'Filhos por camada e grupo',
    blocks: [
      {
        kind: 'p',
        text: 'Até a formatVersion 10, allowedChildren lista os filhos um a um, por id. A formatVersion 11 deixa um item ser uma cláusula { "layer": "<id da camada>", "groups": ["<id>", …] } (groups é opcional) e deixa a camada declarar grupos (groups) a que os tipos dela pertencem. Assim um dono aceita uma camada inteira, ou só alguns grupos dela, sem repetir os ids e sem editar todos os donos quando a camada ganha um tipo.',
      },
      { kind: 'code', code: inPtBR(CHILDREN_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'layer',
            text: 'Obrigatório na cláusula. O id de uma camada da especialização, que não pode ser a do próprio dono antes da formatVersion 13 (filhos devem estar em outra camada); a partir da 13 pode. Sem groups, cobre todos os tipos da camada.',
          },
          {
            term: 'groups',
            text: 'Na cláusula: opcional e não vazio; cobre os tipos da camada que estão em algum dos grupos, e cada grupo precisa existir na camada da cláusula. Na camada: lista de { id, name, description? }, com id não vazio e único na camada e name não vazio; a ordem é a dos cabeçalhos. No tipo: lista não vazia, sem repetição, de grupos da própria camada.',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'O conjunto de filhos de um dono é a união dos itens de allowedChildren, na ordem deles; dentro de uma cláusula, os tipos vêm na ordem da camada; um tipo repetido fica na primeira posição. A cláusula só tem layer e groups: outra propriedade é erro.',
          'Um tipo sem groups só entra por uma cláusula da camada inteira ou pelo próprio id. requiresOwner é conferido no conjunto resolvido: o tipo precisa estar no conjunto de algum dono, por id, por camada ou por grupo.',
          'Avisos, que não bloqueiam: allowedChildren com 20 ids ou mais em texto (uma cláusula cobre a camada ou os grupos; com 19 não avisa) e grupo declarado que nenhum tipo usa.',
          'Fora do contrato de versão: incluir, mudar ou tirar groups, ou trocar uma lista de ids por uma cláusula, é compatível e nunca pede migração.',
          'No accepts de um slot (formatVersion 26) a cláusula também aceita except, uma lista não vazia de ids únicos de tipos que a cláusula cobre: { "layer": "actions", "except": ["scroll"] } pega a camada menos esses tipos, item por item (outro item da mesma lista ainda pode citar um deles). Use quando um slot aceita uma camada inteira menos o próprio tipo ou alguns outros. Só o accepts de um slot aceita a chave, e a checagem é só do filho direto.',
          'Na mesma camada (formatVersion 13): a cláusula { layer } da própria camada e o id de um tipo da mesma camada, inclusive o do próprio tipo, valem em allowedChildren. Só a anotação tipada se vincula assim, e o ciclo continua barrado: uma anotação nunca é dona de si mesma nem de uma ancestral. Antes da 13, a camada do próprio dono é o erro de sempre.',
        ],
      },
    ],
  },
  {
    id: 'roles',
    title: 'Papéis no vínculo (childRoles)',
    blocks: [
      {
        kind: 'p',
        text: 'Um dono às vezes liga o mesmo tipo de filho em pontos diferentes dele: o Button tem um evento de clique e um de pressionar, e os dois são um navigate. Se o filho precisa dizer em que ponto do dono se liga, isso é um papel, não um campo do filho nem um id de tipo. A formatVersion 11 declara os papéis no dono, com childRoles, e um nome para o seletor, com childRolesLabel.',
      },
      { kind: 'code', code: inPtBR(ROLES_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'childRoles',
            text: 'Lista não vazia de { id, name, description? }, com id não vazio e único no tipo e name não vazio. O papel pertence ao vínculo, não ao filho: o mesmo tipo de filho pode ocupar papéis diferentes no mesmo dono. Só vale em tipo com allowedChildren.',
          },
          {
            term: 'childRolesLabel',
            text: 'Texto não vazio: o nome com que a app chama o seletor do papel (ex: "Trigger"). Só vale com childRoles. Sem ele, a app usa "Papel".',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'No contrato de versão (toda versão com papéis, da formatVersion 11 em diante; o passo que cobre a quebra é da formatVersion 12): o id do papel é dado que as anotações guardam (parentRole). Tirar um papel de um tipo, ou dar childRoles a um tipo que não tinha, é quebra e pede um passo rename-role, remove-role ou set-role em migrations; acrescentar um papel a um tipo que já tinha papéis é aditivo. Continuam fora do contrato o name e a description do papel, a ordem dos childRoles e o childRolesLabel.',
          'Numa versão anterior à 11 o erro é só é permitido com formatVersion 11, no caminho exato. Os passos de migração dos papéis são da formatVersion 12.',
        ],
      },
    ],
  },
  {
    id: 'docrepos',
    title: 'Documento em repositório externo (docRepos)',
    blocks: [
      {
        kind: 'p',
        text: 'Até a formatVersion 10, o doc de um tipo é um arquivo .md dentro do pacote. Quando a documentação do componente vive no repositório do design system ou do contrato, a formatVersion 11 declara na raiz os repositórios de documentos (docRepos) e deixa o doc do tipo apontar para um arquivo de um deles, sem copiá-lo para o pacote.',
      },
      { kind: 'code', code: inPtBR(DOC_REPOS_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'docRepos',
            text: 'Na raiz: lista de { id, url, urlTemplate?, ref? } com as mesmas regras do repo de uma plataforma (url http(s):// sem espaços; urlTemplate com {path}; ref informativa). O id segue [a-z0-9-]+ e é único na lista.',
          },
          {
            term: 'doc',
            text: 'Em texto, é o arquivo .md do pacote (como desde a formatVersion 4); como objeto { repo, path }, é um arquivo do repositório declarado em docRepos.',
          },
          { term: 'repo', text: 'O id de um repositório declarado em docRepos.' },
          {
            term: 'path',
            text: 'Relativo à raiz do repositório, com /, sem ., .. nem / no começo (como o path do code); termina em .md e não tem #.',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'O pacote não leva o documento: o doc objeto não conta como arquivo citado do pacote, então uma especialização cujos únicos arquivos citados são documentos externos vale como arquivo isolado, e a validação do pacote não confere o documento externo.',
          'Fora do contrato de versão: incluir, mudar ou tirar docRepos, ou trocar o doc entre texto e objeto, é compatível e nunca pede migração. Aviso, que não bloqueia: repositório de docRepos que nenhum doc usa.',
          'Numa versão anterior à 11 o erro é só é permitido com formatVersion 11, no caminho exato.',
        ],
      },
    ],
  },
  {
    id: 'refs',
    title: 'Referências e etiquetas',
    blocks: [
      { kind: 'p', text: 'Um campo ref aponta para um alvo. São alvos válidos:' },
      {
        kind: 'list',
        items: [
          'tuplas de anotações livres, se accepts.free for true;',
          'campos de anotações tipadas (de qualquer especialização aplicada) cujas tags contenham alguma etiqueta de accepts.tags. Numa table com tags, cada linha é um alvo, nomeada pela coluna rowLabel;',
          'a anotação inteira de um dos tipos de accepts.annotations (formatVersion 14): ids de tipo ou cláusulas { layer, groups } da mesma especialização, como em allowedChildren. Com annotations, o ref aponta para a anotação, e não para um campo dela.',
        ],
      },
      {
        kind: 'p',
        text: 'O alvo pode estar em qualquer marcação e imagem do projeto. Referências são por id: sobrevivem a renomear a chave da tupla. Se o alvo for excluído, a referência fica quebrada e a anotação aparece como incompleta; o desfazer restaura tudo.',
      },
      {
        kind: 'p',
        text: 'Etiquetas recomendadas (reutilize em novas especializações):',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'data-field',
            text: 'Atributo de um modelo de dados (classe, entidade, DTO).',
          },
        ],
      },
    ],
  },
  {
    id: 'code',
    title: 'Plataformas e code',
    blocks: [
      {
        kind: 'p',
        text: 'O code de um tipo diz como se cria uma instância dele em cada plataforma: symbol é o que se chama, path é o arquivo que o define, params e values dizem como passar os campos, notes orienta. O agente lê o arquivo para saber a assinatura e escreve a chamada na solução. O mapeamento não guarda nada sobre a solução: ele não sabe onde ela está nem o que foi escrito nela, e o code não é o código gerado para uma anotação.',
      },
      {
        kind: 'p',
        text: 'Uma plataforma é um alvo de código em que o agente escreve a solução: o app Android, o app iOS, o BFF que gera o JSON de uma tela de SDUI. A formatVersion 2 declara as plataformas e o code dos tipos; a 5 acrescenta o repo, o repositório da biblioteca naquela plataforma. A formatVersion 1 continua válida (é a 2 sem plataformas e sem code).',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'platforms',
            text: 'Na raiz, opcional. Lista de { id, name, language, repo? }: os alvos de código em que o agente escreve a solução. id no formato [a-z0-9-]+ e único; name é exibido; language é informativo (diz ao agente em que linguagem escrever a chamada).',
          },
          {
            term: 'repo',
            text: 'Em cada plataforma, opcional, só na formatVersion 5: { url, urlTemplate?, ref? }, o repositório da biblioteca naquela plataforma, onde estão os arquivos citados nos path. Sem ele, o agente só chega ao arquivo pelo clone local que o projeto informar.',
          },
          {
            term: 'code',
            text: 'Em cada tipo de anotação, opcional, por id de plataforma declarada: como se cria uma instância do tipo em cada uma, com as propriedades abaixo.',
          },
          {
            term: 'symbol',
            text: 'Obrigatório em cada entrada de code: o que se chama para criar uma instância do tipo naquela plataforma (um composable, uma view, uma classe, a função do BFF que gera o JSON do componente). O agente escreve a chamada a esse símbolo.',
          },
          {
            term: 'path',
            text: 'Opcional em cada entrada de code: o arquivo que define o symbol, relativo à raiz do repo da plataforma (com /, sem ., .. nem letra de unidade) e sem linha. O agente o lê para saber a assinatura antes de escrever a chamada, e a app mostra a linha "Definição" nos Detalhes.',
          },
          {
            term: 'params',
            text: 'Com que nome cada campo do tipo é passado na chamada: chave do campo → nome do parâmetro. Campos fora de params não são passados.',
          },
          {
            term: 'values',
            text: 'Como cada valor de enum é escrito no código: campo enum → (valor no mapping → texto no código). Valor sem tradução é passado como está.',
          },
          {
            term: 'notes',
            text: 'Orientação livre para o agente que escreve a chamada: o que passar além dos campos, ordem, cuidados.',
          },
          {
            term: 'variants',
            text: 'Opcional (formatVersion 9). Um campo enum do tipo escolhe a variante do código: { field, cases }. Cada valor do campo (uma das options) tem um caso que troca symbol, path e notes e soma params e values aos da base (a partir da formatVersion 45 uma entrada de params ou slots com o valor null remove a entrada da base daquela chave); um nível só, e o caso não pode ser vazio. A anotação é lida pelo código já resolvido para o valor dela.',
          },
        ],
      },
      { kind: 'p', text: 'O repo de uma plataforma tem três propriedades:' },
      {
        kind: 'terms',
        items: [
          {
            term: 'url',
            text: 'Obrigatória. Endereço do repositório da biblioteca naquela plataforma (http:// ou https://, sem espaços).',
          },
          {
            term: 'urlTemplate',
            text: 'Opcional. Modelo do endereço de um arquivo, com {path} (ex: https://github.com/org/app-android/blob/v3/{path}). Serve a GitHub, GitLab, Bitbucket ou um servidor interno. Sem ele, a app e o servidor MCP não montam link.',
          },
          {
            term: 'ref',
            text: 'Opcional, texto não vazio. A revisão (tag, branch ou commit) da biblioteca a que o code corresponde. É informativa: aparece na app e no servidor MCP, mas não entra no link.',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'Como o agente chega ao arquivo: pelo urlTemplate do repo da plataforma, na especialização dona do tipo, com {path} trocado pelo path (a app mostra esse link na linha "Definição" logo depois de aplicar a especialização); ou pelo clone local, que o projeto pode informar em Configurações › Repositórios › Código (platformRepos[plataforma].localPath, uma sobreposição local: o caminho local do arquivo é o localPath mais o path).',
          'Plataformas com o mesmo id em especializações diferentes são o mesmo alvo de código. Cada especialização declara o repo da própria biblioteca, e eles podem diferir: o link de um tipo usa o repo da especialização dele.',
          'code só vale em especializações que declaram platforms; os ids citados precisam estar em platforms, e as chaves de params e values precisam ser campos do tipo.',
          'variants só a partir da formatVersion 9 (antes, o erro é só é permitido com formatVersion 9, no caminho code.<plataforma>.variants); field é a key de um campo enum do tipo; cases não vazio, com chaves nas options do campo e casos não vazios; params e values dos casos seguem as regras dos da base.',
          'Plataforma em que algum tipo tem path e que não declara repo gera um aviso da especialização (path-without-repo), não um erro: o arquivo é citado, mas o agente não sabe em que repositório procurá-lo.',
        ],
      },
      { kind: 'code', code: inPtBR(CODE_EXCERPT) },
      {
        kind: 'list',
        items: [
          'android.symbol é o composable que se chama para criar um Button; android.path é o arquivo que o define, e o agente o lê para ver a assinatura antes de escrever a chamada.',
          'bff é uma plataforma como as outras: o symbol é a função Kotlin que gera o nó JSON do Button (com.app.bff.sdui.button), com o arquivo dela em path, e não o nome do nó ("button") que sai no JSON.',
          'params diz o nome do parâmetro que recebe cada campo (estilo vai em style no Android e em variant no BFF); values diz como o valor primary é escrito no Android (ButtonStyle.Primary).',
        ],
      },
    ],
  },
  {
    id: 'containers',
    title: 'Containers (tamanhos prontos)',
    blocks: [
      {
        kind: 'p',
        text: 'A formatVersion 6 deixa a especialização oferecer tamanhos prontos de container: o objeto de topo do canvas (uma tela de app, um painel, um cartão) criado sem arquivo, só com tamanho e cor de fundo. No diálogo Novo container, a lista Tamanho predefinido traz Personalizado e Tamanho da seleção (do núcleo; o segundo é o retângulo da marcação selecionada e fica desabilitado sem seleção) e, abaixo, os containers de cada especialização aplicada, agrupados pelo nome dela. Tamanhos de dispositivo (celular, tablet, desktop) vêm da especialização, não do núcleo.',
      },
      { kind: 'code', code: inPtBR(CONTAINERS_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'containers',
            text: 'Na raiz, opcional, só na formatVersion 6. A lista de tamanhos prontos. Escolher um preenche largura, altura e cor de fundo do diálogo, que a pessoa ainda pode editar. O agente a lê em get_specialization e a usa no add_container.',
          },
          {
            term: 'id',
            text: 'Obrigatório. No formato [a-z0-9-]+ e único na especialização.',
          },
          {
            term: 'name',
            text: 'Obrigatório, não vazio. É o texto da opção na lista.',
          },
          {
            term: 'width',
            text: 'Obrigatória. Largura em pixels, inteiro de 1 a 20000.',
          },
          {
            term: 'height',
            text: 'Obrigatória. Altura em pixels, inteiro de 1 a 20000.',
          },
          {
            term: 'background',
            text: 'Opcional. Cor #RRGGBB ou, a partir da formatVersion 23, { "$token": "nome" }: um token de cor da mesma especialização (só o nome, sem alpha nem over). O token é lido na seleção do container (os seus eixos sobre os do projeto), uma cor com alpha é composta sobre o branco, e um token que não existe ou não é cor é um erro em containers[n].background. Sem ela, o container nasce branco (#FFFFFF).',
          },
        ],
      },
      {
        kind: 'p',
        text: 'A formatVersion 21 acrescenta as classes de container: conjuntos nomeados de classes que a biblioteca declara na raiz e a que um tipo pode ser restrito (appliesIn, seção "Onde o tipo se aplica"). Um conjunto com by (width ou height) é calculado pelo tamanho do container em unidades, que é o seu tamanho em pixels dividido pela sua densidade: toda classe, menos a última, tem below, crescente ao longo da lista, e a classe é a primeira cujo below é maior que o tamanho, senão a última (um container de 1080 px de largura na densidade 3 tem 360 unidades de largura: compact, below 600). Um conjunto sem by é escolhido por container, e um tamanho pronto pode carregar a escolha. A biblioteca dá nome aos conjuntos e às classes: o formato não conhece breakpoint nem plataforma. As chaves ficam fora do contrato de versão.',
      },
      { kind: 'code', code: inPtBR(CONTAINER_CLASSES_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'containerClasses',
            text: 'Na raiz, opcional, só na formatVersion 21. Uma lista de conjuntos { id, name, by?, classes }. O id está no formato [a-z0-9-]+ e é único; width e height são reservados (são lidos por $container.width e $container.height). by é "width" ou "height": com ele o conjunto é calculado pelo tamanho do container; sem ele, é escolhido por container. classes é uma lista não vazia de { id, name, below? } com o id único no conjunto; num conjunto calculado toda classe, menos a última, tem below (um número maior que 0, em unidades, crescente ao longo da lista) e a última não tem; num conjunto escolhido below é erro.',
          },
          {
            term: 'classes',
            text: 'Num tamanho pronto, opcional, só na formatVersion 21. A escolha que o tamanho carrega: id do conjunto para id da classe, só para conjuntos escolhidos desta especialização. Um conjunto que não existe, um conjunto calculado ou uma classe que o conjunto não declara é erro, em containers[n].classes.<set>.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'A 5 continua aceita: uma especialização sem containers só aparece na lista com Personalizado e Tamanho da seleção. A lista está fora do contrato de versão: acrescentar, mudar ou remover tamanhos nunca é quebra nem pede migração. A biblioteca material3-compose do repositório traz Celular 360 × 800, Celular grande 412 × 915, Tablet 800 × 1280 e Desktop 1440 × 900.',
      },
    ],
  },
  {
    id: 'floating',
    title: 'Tipo flutuante',
    blocks: [
      {
        kind: 'p',
        text: 'A formatVersion 7 deixa um tipo de anotação ser flutuante (floating: true). A instância de um tipo flutuante é uma marcação flutuante: um comentário solto, como um post-it, que vive só no canvas e fica fora do pertencimento nos dois sentidos: nunca é filha de um container ou de uma marcação e nunca é mãe. É desenhada acima de tudo, inclusive sobre fotos mesmo com Mostrar componentes sobre fotos desligado, e arrastá-la move só ela. Adicionar (botão da Paleta) cria sempre no canvas, no centro da vista; arrastar da Paleta solta onde cair. A relação com uma tela ou um elemento é uma seta, não o pertencimento.',
      },
      {
        kind: 'p',
        text: 'Use floating só para o que é comentário ou anotação solta que não pertence a uma tela (uma nota, um recado, uma regra de negócio); nunca para componentes de interface.',
      },
      { kind: 'code', code: inPtBR(FLOATING_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'floating',
            text: 'Booleano, opcional; o padrão é false. Só a partir da formatVersion 7: numa versão anterior o erro é só é permitido com formatVersion 7, no caminho do tipo.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'A formatVersion 36 deixa um tipo de anotação dizer como são desenhadas as setas que tocam suas marcações, com arrows no tipo; a partir da formatVersion 40 vale também em um tipo que se aplica a setas, como o visual de cada seta que leva uma anotação do tipo: line é solid (o visual de hoje) ou dashed; start (a ponta from, padrão none) e end (a ponta to, padrão arrow) são none, arrow, open-arrow, hollow-triangle, diamond, hollow-diamond ou dot; color é #RRGGBB ou { "$token": "<nome>" }, um token de cor da especialização lido no modo de desenho da seta (o do contêiner quando as duas pontas estão nele, o do projeto nos demais casos); variants é { field, cases }, em que field é um campo enum de primeiro nível do tipo e cada caso substitui line, start, end ou color (o valor da anotação escolhe o caso, senão o default do campo, senão a base). Uma chave ausente mantém o valor de hoje, e é preciso ao menos uma chave. A primeira fonte que declara arrows decide, inteira: as anotações da própria seta na ordem do projeto, depois as da marcação from, depois as da marcação to; senão o visual de hoje. Dashed desenha 6 pixels de tela cheios e 4 vazios. É erro abaixo da formatVersion 36 em um tipo de marcação e abaixo da 40 em um tipo de seta (só é permitido com formatVersion 36 ou 40, na chave). O rótulo de uma seta é o próprio name dela. É só desenho, fora do contrato de versão.',
      },
      { kind: 'code', code: inPtBR(ARROWS_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'arrows',
            text: 'Opcional (formatVersion 36; 40 em um tipo que se aplica a setas). Objeto com line ("solid" ou "dashed"), start e end ("none", "arrow", "open-arrow", "hollow-triangle", "diamond", "hollow-diamond" ou "dot"; start, os marcadores além de arrow, dot e none, color e variants são formatVersion 40), color ("#RRGGBB" ou { "$token": "<nome>" }, um token de cor) e variants ({ field, cases }: um campo enum de primeiro nível do tipo escolhe um caso que substitui line, start, end ou color), ao menos uma chave e nenhuma outra.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'A biblioteca de notas do repositório (camada Notas, tipos `note` e `text`, componente post-it com tabela) é um pacote comum, embutido na app e aplicado por padrão: o projeto novo nasce com ela, e o projeto aberto de um schema anterior ao 13 a ganha ao abrir. Ela se remove por Especializações › Remover, como qualquer outra, e não volta. Campos string do tipo aceitam várias linhas na interface (o editor abre em várias linhas quando o texto tem quebra ou passa de 60 caracteres, ou com Shift+Enter; enquanto o texto não tem quebra, o Enter grava e o Shift+Enter quebra a linha).',
      },
    ],
  },
  {
    id: 'decorative',
    title: 'Tipo decorativo',
    blocks: [
      {
        kind: 'p',
        text: 'A formatVersion 25 deixa um tipo de anotação ser decorativo (decorative: true). A instância de um tipo decorativo é uma marcação decorativa: ela desenha algo no próprio espaço (dentro de um container, nos pixels do container e movendo-se com ele, ou no canvas), entra na contenção como filha, como qualquer marcação, e nunca é pai, nem de uma marcação nem de um container. Uma moldura em volta de uma grade de amostras não as engole: clicar numa amostra seleciona a amostra, e clicar na parte vazia da moldura seleciona a moldura.',
      },
      {
        kind: 'p',
        text: 'Uma marcação criada a partir de um tipo decorativo nasce decorativa e atrás (primeira entre as irmãs, então é desenhada abaixo delas); depois a ordem segue os Detalhes como em qualquer marcação. Acrescentar uma anotação do tipo a uma marcação existente não muda o marcador decorativo dela. Um tipo decorativo sem component é válido: dá uma marcação só com contorno.',
      },
      {
        kind: 'p',
        text: 'Use decorative para molduras, colchetes e linhas divisórias de uma página de documentação; nunca para componentes de interface. É erro junto com floating: true, junto com structural: true e em um tipo só de seta, no caminho de decorative.',
      },
      { kind: 'code', code: inPtBR(DECORATIVE_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'decorative',
            text: 'Booleano, opcional; o padrão é false. Só a partir da formatVersion 25: numa versão anterior o erro é só é permitido com formatVersion 25, no caminho do tipo.',
          },
        ],
      },
    ],
  },
  {
    id: 'applies-to',
    title: 'Onde o tipo se aplica',
    blocks: [
      {
        kind: 'p',
        text: 'A formatVersion 7 diz a que uma anotação se aplica com appliesTo no tipo: "marking" (uma marcação, o padrão), "arrow" (uma seta, que liga duas marcações e pode ter anotações por camada como qualquer marcação) ou os dois. O painel de anotações oferece, para a marcação selecionada, só os tipos que se aplicam a marcações, e, para a seta, só os que se aplicam a setas. Um tipo só de seta (appliesTo: ["arrow"]) não tem component nem floating: a seta não tem desenho de componente.',
      },
      { kind: 'code', code: inPtBR(APPLIES_TO_EXCERPT) },
      {
        kind: 'p',
        text: 'O padrão "flutuante que aponta": uma tabela flutuante (floating: true, com o componente da tabela) fica ao lado de uma tela e é ligada ao elemento que ela descreve por uma seta. O dado (os eventos, as propriedades) mora na anotação da tabela flutuante; o agente chega a ela pelas setas que saem do elemento. A coluna ref de uma table é dado, não seta: guarda uma lista de referências a tuplas (linhas de tabela, campos, tuplas livres) e nenhuma ligação é desenhada.',
      },
      { kind: 'code', code: inPtBR(POINTING_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'appliesTo',
            text: 'Lista de "marking" e/ou "arrow", opcional; não vazia, sem repetição. O padrão é ["marking"]. Só a partir da formatVersion 7: numa versão anterior o erro é só é permitido com formatVersion 7, no caminho do tipo.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'A formatVersion 21 acrescenta appliesIn no tipo: as classes de container para as quais o tipo serve, um mapa do id de um conjunto da especialização para uma lista não vazia de suas classes (seção "Containers (tamanhos prontos)"). Uma marcação cujo container tem uma classe num conjunto listado precisa ter uma das classes listadas (qualquer uma das listadas dentro de um conjunto, todos os conjuntos juntos); uma marcação sem classe nesse conjunto (no canvas, flutuante, ou num container sem escolha num conjunto escolhido) não é verificada. Uma marcação fora das classes listadas aparece como pendência.',
      },
      { kind: 'code', code: inPtBR(APPLIES_IN_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'appliesIn',
            text: 'Opcional, só na formatVersion 21: { "<set>": ["<class>", …] }, um objeto não vazio; cada chave é um conjunto da mesma especialização; cada lista é não vazia, sem repetição, de classes desse conjunto. Erros no caminho appliesIn.<set>: o conjunto "x" não existe, "c" não é uma classe de "x", não pode ser vazio, valores repetidos. Num tipo que não se aplica a marcações em um container (só seta ou flutuante) o erro é appliesIn só em um tipo que se aplica a marcações em um contêiner. Numa versão anterior o erro é só é permitido com formatVersion 21, no caminho do tipo.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'A formatVersion 30 acrescenta usage no tipo: quando usá-lo, para que uma ferramenta que procura um componente pela sua finalidade ache o certo. when diz para que o tipo serve e quando escolhê-lo; whenNot diz quando outro tipo é o certo; aliases lista os outros nomes pelos quais as pessoas o pedem; emphasis diz o quanto uma instância se destaca, ou por um nível (high, medium ou low) para o tipo todo ou, por campo, quais opções de um dos seus campos enum carregam cada nível; related lista os tipos que as pessoas confundem com este ou usam ao lado dele. usage é opcional: uma ferramenta que o lê funciona sem ele e diz o que inferiu.',
      },
      { kind: 'code', code: inPtBR(USAGE_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'usage',
            text: 'Opcional, só na formatVersion 30, em qualquer tipo: um objeto estrito com ao menos um de when, whenNot, aliases, emphasis e related. when e whenNot são um texto de 1 a 400 caracteres cada. aliases são de 1 a 16 textos distintos (distintos depois de aparar e ignorando maiúsculas e acentos) de 1 a 48 caracteres. emphasis é "high", "medium" ou "low", ou { "field": "<chave>", "high"?: […], "medium"?: […], "low"?: […] } com um campo enum do primeiro nível do tipo, ao menos um nível, cada opção do campo em um lugar só. related são de 1 a 12 ids distintos de tipos da especialização, em qualquer camada, nunca o próprio tipo. Erros no caminho usage: antes da 30 só é permitido com formatVersion 30; uma chave desconhecida, um objeto vazio, um texto vazio ou longo demais, um apelido repetido, um campo que não é enum do tipo, uma opção que o campo não tem ou listada duas vezes, um tipo relacionado que não existe, o próprio tipo ou um id repetido.',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'usage fica fora do contrato de versões: acrescentar, mudar ou remover não é uma quebra e não pede migração.',
          'Um tipo sem usage nunca é erro nem aviso, em um arquivo de qualquer versão.',
        ],
      },
      {
        kind: 'p',
        text: 'A formatVersion 31 acrescenta styles no tipo: aparências de exemplo nomeadas do tipo, como documentação e como oferta a quem monta uma tela; um estilo nunca entra em um projeto sozinho. Cada estilo tem um name, uma description opcional e os valores de alguns dos campos do tipo. A biblioteca que documenta os seus estilos o faz em uma seção "Styles" do documento do tipo, uma linha por estilo: uma convenção, não uma chave do formato.',
      },
      { kind: 'code', code: inPtBR(STYLES_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'styles',
            text: 'Opcional, só na formatVersion 31, em qualquer tipo: uma lista não vazia de { name, description?, values }. name não é vazio e é único no tipo, ignorando maiúsculas. values guarda só campos do tipo, nunca um campo ref; cada valor é válido para o seu campo e uma linha de table não tem _id, como em examples. Antes da 31 o erro é só é permitido com formatVersion 31, em styles.',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'styles fica fora do contrato de versões: acrescentar, mudar ou remover não é uma quebra e não pede migração.',
          'No nível 3 da biblioteca, um valor icon (ou o default de um campo icon) que não está no conjunto de ícones da biblioteca é um aviso.',
        ],
      },
    ],
  },
  {
    id: 'notices',
    title: 'Avisos (notices)',
    blocks: [
      {
        kind: 'p',
        text: 'A formatVersion 10 deixa a especialização avisar sobre um tipo, um campo ou uma coluna de table com notices: uma lista de avisos curtos, escritos por quem gera a especialização, para registrar que duas fontes discordam (o contrato diz uma coisa e o código outra), que algo está pendente numa delas, obsoleto ou removido. A app mostra o aviso ao lado do tipo, do campo ou da coluna; o agente o lê ao instanciar o tipo.',
      },
      { kind: 'code', code: inPtBR(NOTICES_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'kind',
            text: 'Obrigatório. Um de removed (Removido: saiu do contrato e não deve ser usado), deprecated (Obsoleto: a message diz o que usar no lugar), diverges (Diverge: as fontes discordam, a message diz em quê) e pending (Pendente: uma fonte já tem e a outra ainda não; o nome da plataforma ou da origem vai na message). A gravidade é fixa: removed > deprecated = diverges > pending.',
          },
          {
            term: 'message',
            text: 'Obrigatória. O que a pessoa precisa saber: texto não vazio e que não seja só espaços.',
          },
          {
            term: 'since',
            text: 'Opcional. Desde quando o aviso vale: data real no formato AAAA-MM-DD.',
          },
          {
            term: 'ref',
            text: 'Opcional, texto livre não vazio. De onde o aviso vem (a página do contrato, o arquivo do código).',
          },
        ],
      },
      {
        kind: 'list',
        items: [
          'Os avisos aparecem na ordem removed, deprecated, diverges, pending e, dentro do mesmo kind, na ordem do arquivo. Dois avisos com o mesmo kind e a mesma message na lista são o erro aviso repetido.',
          'O aviso só informa: nenhum, nem removed, impede importar a especialização, aplicá-la, criar uma anotação do tipo ou aceitar uma proposta. Também não é pendência: a janela Incompletas não muda. A página do Catálogo mostra os avisos do tipo, do campo e da coluna, quer alguma anotação os use ou não; os Detalhes da anotação e a revisão da proposta não mostram nenhum, nem a janela Avisos (que tem só avisos de acessibilidade).',
          'Fora do contrato de versão: incluir, mudar ou tirar notices é compatível e nunca pede migração. Quem gera a especialização regrava a cada rodada todos os avisos da sua origem (o mesmo ref) e não toca nos outros; o aviso curado à mão só sai quando o autor revê o doc. O aviso gerado some sozinho quando a diferença entre as fontes some. Atualizar a especialização só por avisos não mostra impacto.',
        ],
      },
    ],
  },
  {
    id: 'sources',
    title: 'Origens (sources)',
    blocks: [
      {
        kind: 'p',
        text: 'A formatVersion 3 diz a que elementos de um sistema externo (uma ferramenta de design, outro catálogo de componentes…) cada tipo corresponde e de que propriedade de origem vem cada campo. É o que um agente de importação usa para saber que componente vira que tipo, sem deduzir pelo nome; as propostas que ele cria usam essa correspondência. O app não interpreta system nem os nomes: só valida a estrutura. Na formatVersion 4, um sistema declarado em origins é executável: a especialização diz como ler o JSON dele e montar uma tela de componentes.',
      },
      { kind: 'code', code: inPtBR(SOURCES_EXCERPT) },
      {
        kind: 'terms',
        items: [
          {
            term: 'sources',
            text: 'Opcional. Num tipo de anotação: lista de { system, id?, name? }, cada uma com pelo menos id ou name (um tipo pode corresponder a vários elementos, ex: variantes antigas e novas). Num campo ou coluna de table: lista de { system, name, values? }, a propriedade de origem do valor.',
          },
          {
            term: 'system',
            text: 'Nome do sistema de origem. system, id e name são textos não vazios; as comparações são exatas (maiúsculas contam).',
          },
          {
            term: 'values',
            text: 'Na origem de um campo, só em campos enum: valor de origem → uma das options (os destinos precisam existir em options).',
          },
        ],
      },
      {
        kind: 'p',
        text: 'sources só existe a partir da formatVersion 3: nas versões 1 e 2 o arquivo é recusado com a mensagem de versão, em vez de ignorar as origens.',
      },
      {
        kind: 'p',
        text: 'Num sistema executável (declarado em origins, formatVersion 4 a 21; a partir da 22 as sources são dados simples e o plugin de um formato de arquivo substitui as origins):',
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'path',
            text: 'Na origem de um campo ou coluna: o caminho do valor dentro das props do nó externo (a.b[0].c, sem [*]). Até a 21: obrigatório num sistema declarado em origins e proibido nos demais, e name passa a ser só o nome de exibição. A partir da 22: vale em qualquer sistema, como dado para os plugins, e a origem precisa de name ou path.',
          },
          {
            term: 'slot',
            text: 'Na origem de um tipo: o nome do slot do componente que recebe os filhos do nó externo.',
          },
          {
            term: 'ignore',
            text: 'Na origem de um tipo: props que o nó externo traz e o desenho não usa (sem aviso de propriedade desconhecida). São dados para os plugins de formato de arquivo.',
          },
          {
            term: 'origins',
            text: 'Na raiz: a declaração executável de cada sistema, com node (chaves do nó), screen (largura, altura, fundo e raízes com âncora e película), booleans e examples (telas de exemplo). O app executa a declaração, nunca código da especialização. Até a formatVersion 21; recusada a partir da 22.',
          },
          {
            term: 'kind',
            text: 'Opcional na origem (formatVersion 15). tree (padrão) lê o JSON de um backend por node e screen; measured recebe uma árvore de retângulos medidos pela op import_measured do MCP e aceita só system, kind, name e booleans.',
          },
        ],
      },
      { kind: 'code', code: inPtBR(ORIGINS_EXCERPT) },
    ],
  },
  {
    id: 'package',
    title: 'Biblioteca: o pacote',
    blocks: [
      {
        kind: 'p',
        text: 'Com a formatVersion 4, uma especialização é uma biblioteca: um pacote, que é a pasta da especialização com tudo o que ela cita. Todo caminho citado é relativo ao arquivo da especialização, com /, sem .. nem letra de unidade, e termina na extensão esperada.',
      },
      { kind: 'code', code: inPtBR(PACKAGE_TREE) },
      {
        kind: 'terms',
        items: [
          {
            term: 'component',
            text: 'Em cada tipo: o arquivo .json do componente que o desenha (formato em docs/COMPONENT-FORMAT.md). Opcional: um tipo sem componente continua valendo, só não tem desenho.',
          },
          { term: 'doc', text: 'Em cada tipo: o documento markdown (.md) do tipo.' },
          {
            term: 'notes',
            text: 'Em cada tipo (formatVersion 38): um .md do pacote que é a seção livre da página do componente no Catálogo, posta por catalogPage.sections (o id notes) e intitulada por catalogPage.notesTitle (opcional; sem ele a seção não mostra título). Nunca { repo, path }. O mesmo markdown do doc, mais os blocos dos documentos do Catálogo.',
          },
          {
            term: 'examples',
            text: 'Em cada tipo: exemplos com name único e um só modo, values (valores dos campos do tipo; um campo table aceita só a lista de linhas, como no preview do componente, e ref não entra) ou system com file (o JSON de um nó de um sistema de origins; até a formatVersion 21).',
          },
          {
            term: 'fonts',
            text: 'Na raiz: lista de { family, file, weight?, style? } com arquivo .ttf, .otf, .woff ou .woff2. Fonte ausente avisa e o desenho usa a fonte do sistema.',
          },
          {
            term: 'origins',
            text: 'Na raiz: a declaração de origem executável (seção anterior), com telas de exemplo em examples (até a formatVersion 21).',
          },
          {
            term: 'migrations',
            text: 'Na raiz: o contrato de versão (próxima seção).',
          },
          {
            term: 'fileFormats',
            text: 'formatVersion 20, na raiz: lista de { id, name, extension, plugin, contract, scope?, description?, examples? }. O id ([a-z0-9][a-z0-9-]*, único) é citado como <specId>/<formatId>; plugin é um arquivo .js do pacote (no máximo 1 MiB); contract é obrigatório e só 1; scope é project (padrão), container ou marking (marking a partir da formatVersion 37: o formato exporta uma marcação e as suas descendentes, e o plugin lê target.marking); cada exemplo tem name único, um file no formato e, opcionalmente, input (uma projeção .json, para um plugin que só tem generate). Os arquivos precisam existir no pacote. Fora do contrato de versão.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'Um plugin de fileFormats é um arquivo de texto do pacote, lido pelo app e pelo servidor MCP e copiado com o pacote para specs/<id>/. Ele só roda isolado: vê apenas a sua entrada, devolve texto ou operações (que viram uma proposta para revisão), não tem disco, rede nem armazenamento e tem tempo limite. O servidor MCP o executa (export_format, import_format e validate_library) e o app também o executa, isolado (Exportar em um formato, Importar de um formato e a validação de um pacote).',
      },
      { kind: 'code', code: FILE_FORMATS_EXCERPT },
      {
        kind: 'p',
        text: 'No app, Especializações › Aplicar pasta… (Chrome e Edge) ou Aplicar zip… confere o pacote pelos três níveis: erros bloqueiam, avisos deixam aplicar. Aplicar copia a pasta inteira para specs/<id>/ no projeto; Atualizar de pasta… ou de zip… regrava a cópia e Remover a apaga. Uma especialização v4 ou v5 que não cita nenhum arquivo do pacote (sem component, doc, examples, fonts nem origins) vale como arquivo .json isolado; a que cita é recusada em .json: a biblioteca precisa da pasta inteira. O repositório traz bibliotecas completas em libraries/ (por exemplo, a material3-compose, com 50 tipos do Material 3 para Jetpack Compose e a fonte Roboto) e, em examples/libraries/sdui-backend/, o exemplo da origem executável.',
      },
      {
        kind: 'p',
        text: 'A formatVersion 29 acrescenta design na raiz: as regras de design da própria biblioteca, que a orientação de design lê junto das genéricas. spacing dá a escala (um { "$tokens": "<grupo>" } ou uma lista de números e { "$token" }) e a margem da tela (um valor, ou um por classe de um conjunto de classes); typography.roles nomeia os papéis de tipografia; actions.primary lista os tipos (e as opções de enum) que são a ação primária de uma tela; rules guarda regras próprias (id lib.<nome>, topic, text, severity must ou should, why) e alterações em uma regra genérica (overrides, um reason obrigatório e off, params ou check: false). Uma biblioteca pode mudar ou desligar qualquer regra, as must inclusive, com o seu motivo; nada a impede. A seção fica como escrita, fora do contrato de versões.',
      },
      { kind: 'code', code: DESIGN_EXCERPT },
      {
        kind: 'p',
        text: 'topics em uma entrada de documents (formatVersion 29) lista os tópicos de design que o documento cobre: ao menos um id distinto entre spacing, alignment, hierarchy, typography, color, layout, components, forms, states, navigation, content e accessibility.',
      },
      { kind: 'code', code: DOCUMENT_TOPICS_EXCERPT },
      {
        kind: 'list',
        items: [
          'Antes da 29, design e topics são o erro só é permitido com formatVersion 29. Um app ou MCP anterior à 29 lê o arquivo como uma versão mais nova e não o aplica.',
          'Dois avisos em um arquivo válido: design-unknown-rule (um overrides sem essa regra no catálogo do guia de design) e design-unknown-param (um nome em params que a regra não tem). O catálogo cresce com a versão do MCP, e a ferramenta de orientação ignora uma entrada que tenha um dos dois.',
        ],
      },
      {
        kind: 'p',
        text: 'A formatVersion 32 acrescenta patterns na raiz: os padrões de tela da biblioteca, cada um um arquivo do pacote. id ([a-z0-9-]+, único) dá nome ao padrão junto com o id da biblioteca (ui/team-list); name é obrigatório; description é texto; when e whenNot dizem, em até 400 caracteres cada, quando o padrão serve e quando não serve; aliases são de 1 a 16 outros nomes pelos quais as pessoas o pedem, de 1 a 48 caracteres, com as regras de usage.aliases; file é o arquivo do padrão, um caminho .json dentro do pacote que nenhuma outra entrada cita; doc é um caminho .md dentro do pacote (a forma { repo, path } não é aceita); appliesIn lista as classes de container para as quais o padrão serve, conjunto para classes, como em um tipo. As ferramentas desta etapa leem estas chaves. O arquivo do padrão é descrito a seguir.',
      },
      { kind: 'code', code: inPtBR(PATTERNS_EXCERPT) },
      {
        kind: 'list',
        items: [
          'patterns é opcional: uma biblioteca sem ele é válida e toda ferramenta funciona sem ele. Tem de 1 a 50 entradas e fica como escrito, fora do contrato de versões (acrescentar, mudar ou remover uma entrada não pede migração).',
          'Antes da 32, patterns é o erro só é permitido com formatVersion 32. Um app ou MCP anterior à 32 lê o arquivo como uma versão mais nova e não o aplica. O app valida e guarda a chave e os arquivos e não mostra nada deles.',
          'Validação da biblioteca, nível 1: cada file e doc precisa existir no pacote (file not found: <caminho>, em patterns[i].file, patterns[i].doc ou, a partir da formatVersion 38, <tipo>.notes) e um doc ou notes vazio é o aviso empty document. O conteúdo do arquivo do padrão não é aberto ali.',
        ],
      },
      {
        kind: 'p',
        text: 'A formatVersion 40 acrescenta inlineFormats na raiz: os formatos de texto inline de uma biblioteca, para um texto que carrega as próprias tags (HTML próprio, BBCode, uma linguagem de tags de uma interface dirigida por servidor). É uma lista de um ou mais formatos, cada um com id (letras minúsculas, dígitos e hífens, único), tags e, opcionalmente, name, delimiters (dois caracteres únicos e distintos que não sejam letras, dígitos, "/", "=", aspas nem espaço; padrão "<" e ">") e entities (true decodifica &amp;, &lt;, &gt;, &quot;, &apos;, &nbsp;, &#<n>; e &#x<h>;; padrão false). tags leva cada nome de tag em minúsculas a um objeto com qualquer um entre style (as chaves de um trecho de texto, menos text), before e after (texto desenhado em volta do conteúdo), hide: true (o conteúdo não é desenhado), ou icon sozinho (um trecho de ícone: com qualquer outra chave é o erro icon vai sozinho em uma tag). Uma tag lê só os próprios atributos, com $field, $has, $eq e $switch, e tokens; $index, $lines, $var, $provided, $style.name, $container.* e $anchor.* são o erro não disponível em um formato inline. Antes da 40, inlineFormats é o erro só é permitido com formatVersion 40, em inlineFormats. Fica como escrito e fora do contrato de versão: acrescentar, mudar ou remover um formato não exige migração.',
      },
      {
        kind: 'p',
        text: 'A formatVersion 33 acrescenta catalogPage na raiz: o layout da página do componente no Catálogo. sections é uma lista de um ou mais ids distintos entre doc, notes (a partir da formatVersion 38), props, code, sources, gallery e playground: a ordem da lista é a ordem da página e um id fora da lista não aparece (ausente: todos, nesta ordem, com notes logo depois de doc). notesTitle (a partir da formatVersion 38) é o título opcional da seção notes, de 1 a 40 caracteres depois de aparar. header é uma lista de partes distintas entre id (a linha com o id do tipo e a camada), description e notices: uma parte listada aparece, nessa ordem fixa, e [] não mostra nenhuma (ausente: as três).',
      },
      { kind: 'code', code: inPtBR(CATALOG_PAGE_EXCERPT) },
      {
        kind: 'list',
        items: [
          'Uma seção vazia para um tipo nunca aparece, em toda biblioteca, com ou sem a chave: doc (sem documento; um em repositório externo nunca é vazio), props (sem campo), notes (sem a chave notes, com o arquivo ausente ou em branco), code (sem entrada de code), sources (sem grupo de fontes), gallery (sem componente e sem exemplo) e playground (sem componente). A página não mostra texto de estado vazio. O nome do tipo, a marca de contêiner, o botão de adicionar e o erro “o componente não carregou” aparecem sempre.',
          'Uma seção fora da lista, mesmo que algum tipo declare seus dados, é permitida, sem aviso: os dados continuam no arquivo e nas leituras do MCP. Há uma lista para todos os tipos.',
          'Antes da 38, notes em um tipo, o id notes e notesTitle são cada um o erro só é permitido com formatVersion 38, no próprio caminho. Antes da 33, catalogPage é o erro só é permitido com formatVersion 33. A chave fica como escrita, fora do contrato de versões (acrescentar, mudar ou remover nunca exige migração). Um app ou MCP anterior à 33 lê o arquivo como uma versão mais nova e não o aplica.',
        ],
      },
    ],
  },
  {
    id: 'tokens',
    title: 'Tokens de design',
    blocks: [
      {
        kind: 'p',
        text: 'tokens (formatVersion 15, opcional, na raiz) guarda os valores de design da biblioteca com nome: cores, raios, espaçamentos e famílias de fonte. Os componentes de formato 4 leem cada valor com { "$token": "nome" }, em vez de repetir o literal em cada nó. Trocar o valor num lugar só muda o desenho inteiro.',
      },
      { kind: 'code', code: inPtBR(TOKENS_EXCERPT) },
      {
        kind: 'list',
        items: [
          'modes: lista não vazia de nomes distintos no formato [a-z0-9][a-z0-9-]*. A convenção é ["light", "dark"].',
          'values: o nome do token ([a-z0-9][a-z0-9-]*) aponta para um valor, que é texto (cor #rrggbb, rgba(…) ou família de fonte) ou número (raio, espaçamento, tamanho, peso).',
          'Um valor simples vale em todos os modos. Um valor por modo é um objeto com todos os modos de modes (e só eles), todos do mesmo tipo: misturar cor num modo e número no outro é erro.',
          'Embutidos: font-sans e font-mono existem em toda biblioteca, mesmo sem tokens, e são as fontes embutidas Mapping Sans e Mapping Mono; a especialização pode redefini-los em values. O texto sem font.family usa font-sans.',
          'Nesta versão o desenho usa sempre o primeiro modo de modes; um modo não declarado cai no primeiro, sem aviso.',
          'Erros de validação, com o caminho em tokens: só é permitido com formatVersion 15, nome fora do padrão, modes vazio ou com nome repetido, valor por modo sem algum modo (ou com modo que não existe em modes) e valores de tipos diferentes entre os modos. Na validação da biblioteca (nível 2), $token com nome inexistente ou com tipo errado também é erro.',
        ],
      },
      {
        kind: 'p',
        text: 'A partir da formatVersion 23, tokens é um sistema de valores com nome: vários eixos independentes, aliases, valores compostos e metadados. A primeira entrada de cada eixo é o padrão dele; o desenho escolhe uma entrada por eixo, e o eixo ou a entrada que ele não escolhe usa o padrão.',
      },
      { kind: 'code', code: NAMED_VALUES_EXCERPT },
      {
        kind: 'list',
        items: [
          'axes: um objeto nome do eixo → lista não vazia de nomes de entrada distintos ([a-z0-9][a-z0-9-]*). modes é o eixo mode; modes e axes juntos são o erro use modes or axes, not both, e axes antes da 23 é only allowed with formatVersion 23. Na 23 nenhum dos dois é obrigatório: sem eles nenhum valor pode variar.',
          'Valor por eixo: { "$axis": "<eixo>", "<entrada>": <valor>, … } com todas as entradas do eixo e só elas. Um ramo é qualquer valor, ou outro $axis de um eixo diferente; todos os ramos têm o mesmo tipo (e um composto, os mesmos campos).',
          'Alias: { "$token": "nome" } em qualquer lugar de um valor (uma entrada inteira, um ramo ou um campo de composto); numa cor também aceita alpha e over. Pode ler um campo de composto ("title.size") e os embutidos font-sans e font-mono, e sempre resolve na seleção de quem lê. Erros: token inexistente, ciclo de tokens (a → b → a), alpha ou over fora de uma cor e um composto inteiro onde se espera um escalar.',
          'Valor composto: um objeto simples de campos com nome ([a-z][a-zA-Z0-9]*), pelo menos um, cada um um literal, um alias para um escalar ou um valor por eixo desses, sem composto dentro de composto. Numa biblioteca com modes, um objeto simples cujas chaves são exatamente os modes continua sendo o valor por modo da 15 à 22, não um composto.',
          'Metadados: uma entrada pode ser { "$value": <valor>, "$description": "…", "$group": "<nome>", "$notices": […] }. $value é obrigatório, $group segue [a-z0-9][a-z0-9-]* (e nomeia um grupo para { "$tokens": "<grupo>" } em suggestions), $notices é a lista de avisos da versão 10 e outra chave com $ é chave desconhecida. O envoltório só existe no nível da entrada.',
          'tokens, em todas as formas, ficam fora do contrato de versão.',
        ],
      },
    ],
  },
  {
    id: 'icons',
    title: 'Conjunto de ícones',
    blocks: [
      {
        kind: 'p',
        text: 'icons (formatVersion 15, opcional, na raiz) é o caminho de um arquivo .json do pacote, relativo ao arquivo da especialização (sem ., .. nem unidade, com /). O arquivo guarda os ícones da biblioteca; o nó icon dos componentes de formato 4 escolhe um pelo nome.',
      },
      { kind: 'code', code: inPtBR(ICONS_EXCERPT) },
      {
        kind: 'list',
        items: [
          'format é mapping-icons e formatVersion é 1, 2, 3 ou 4 (a 2 é a 1 mais o mirror por ícone; a 3 é a 2 mais o fillRule por caminho; a 4 é a 3 mais o preenchimento em gradiente e o clip; a 1, a 2 e a 3 continuam aceitas). viewBox ([largura, altura] positivos) é obrigatório e vale para todos os ícones que não trazem o seu.',
          'mirror (formatVersion 2 do arquivo, por ícone, padrão false): o ícone vira na horizontal quando a direção de leitura é rtl (uma seta, um chevron; um relógio, não). O nó icon pode vencê-lo com o mirror dele. mirror num arquivo formatVersion 1 é o erro só é permitido com formatVersion 2.',
          'icons: o nome do ícone (^[a-z0-9][a-z0-9-_]*$) aponta para { viewBox?, mirror?, clip?, paths }. paths é uma lista não vazia de { d, fill?, stroke?, width?, cap?, join?, fillRule? }: d são os dados SVG; fill e stroke são true (a cor do nó icon), false (nada) ou uma cor própria; width é a largura do traço em unidades do viewBox (padrão 1); cap (butt, round, square) e join (miter, round, bevel) como em stroke do componente.',
          'fillRule (formatVersion 3 do arquivo, por caminho, nonzero por padrão ou evenodd): com evenodd as formas internas de um caminho (o furo de um anel, o meio de uma estrela que se cruza) são recortadas, como no SVG. Vale só para o preenchimento. fillRule num arquivo formatVersion 1 ou 2 é o erro só é permitido com formatVersion 3.',
          'Gradiente e clip (formatVersion 4 do arquivo): o fill de um caminho pode ser um gradiente { type: linear, angle | from e to, stops }, { type: radial, center?, radius?, stops } ou { type: angular, center?, angle?, stops }, medido no viewBox do ícone (center em frações, radius e from/to em unidades do viewBox); stops são ao menos 2 { offset de 0 a 1, color } com cores literais, e a cor do nó icon não tinge o gradiente. O clip do ícone { d, fillRule? } (em unidades do viewBox) recorta todos os caminhos do ícone. Gradiente ou clip num arquivo formatVersion 1 a 3 é o erro só é permitido com formatVersion 4.',
          'A partir da formatVersion 31 um campo icon guarda o nome de um destes ícones (ou <pacote>:<nome> para um pacote do projeto, depois) e o nó icon o lê; o default do campo só pode ser um nome deste conjunto.',
          'O arquivo faz parte do pacote: a app o copia com a pasta, e a especialização que declara icons não vale como arquivo isolado.',
          'Validação da biblioteca: nível 1, o arquivo existe e é um mapping-icons válido; nível 2, todo nome literal de um nó icon existe no conjunto; nível 3, a opção de um campo enum lido pelo name de um nó icon que não está no conjunto gera aviso.',
        ],
      },
    ],
  },
  {
    id: 'contract',
    title: 'Contrato de versão',
    blocks: [
      {
        kind: 'p',
        text: 'version é a versão do pacote. Ao subir a versão, cada diferença é aditiva (só acrescenta: tipo, campo opcional, opção de enum, componente, documento, exemplo, fonte, ou um desenho novo sem mudar os campos) ou quebra (remove ou renomeia tipo, campo ou opção de enum, torna um campo obrigatório ou muda o type de um campo). Na formatVersion 12, os papéis (childRoles) entram no contrato: tirar um papel de um tipo ou dar papéis a um tipo que não tinha é quebra, e acrescentar um papel a um tipo que já tinha é aditivo. Camadas, labelField, allowedChildren, requiresOwner, description, tags, code, platforms e sources ficam fora do contrato, e também o name e a description do papel, a ordem dos childRoles e o childRolesLabel.',
      },
      {
        kind: 'p',
        text: 'Toda quebra precisa de um passo em migrations, que liga duas versões do pacote (from e to) e lista passos declarativos. Um campo pode ser citado por key ou por tabela.coluna.',
      },
      { kind: 'code', code: inPtBR(MIGRATIONS_EXCERPT) },
      {
        kind: 'terms',
        items: [
          { term: 'rename-type', text: 'Tipo renomeado (from → to).' },
          {
            term: 'remove-type',
            text: 'Tipo removido; mode (convert ou delete) diz o destino das anotações.',
          },
          { term: 'rename-field', text: 'Campo renomeado (from → to).' },
          { term: 'remove-field', text: 'Campo removido.' },
          {
            term: 'add-field',
            text: 'formatVersion 24. Campo (type, field; ou table.coluna) que volta depois de um remove-field de uma migração anterior, com outro significado: mantém a conferência de cada versão correta, não cobre nenhuma quebra e não move valor.',
          },
          {
            term: 'map-values',
            text: 'Opção de enum removida: cada valor antigo aponta para uma option atual.',
          },
          {
            term: 'fill-field',
            text: 'Campo que passou a obrigatório, campo novo obrigatório ou type trocado: o default entra no lugar.',
          },
          {
            term: 'rename-role',
            text: 'formatVersion 12. Papel renomeado no tipo dono (type, from → to). Se to já existia, os dois papéis se juntam. Sem perda nem pendência.',
          },
          {
            term: 'remove-role',
            text: 'formatVersion 12. Papel removido do tipo dono (type, role); mode diz o destino dos filhos: clear mantém o vínculo e apaga o papel (perda; pendência se o dono ainda tem papéis), unlink desvincula o filho (perda; pendência de dono se o tipo do filho exige dono).',
          },
          {
            term: 'set-role',
            text: 'formatVersion 12. Tipo que passou a ter papéis: dá o papel (type, role) aos filhos do dono que não têm papel, só aos do childType quando vem. Preenche e nunca sobrescreve; nunca gera perda. Use antes do rename-type do filho para não perder a informação.',
          },
          {
            term: 'copy-field',
            text: 'formatVersion 19. Copia from para to (type, from, to), ambos campos ou ambos colunas da mesma tabela, nas anotações que casam com when (um objeto de campos de primeiro nível, cada um com texto, número ou lista; todas as chaves precisam casar). O from guarda o valor, o to só é preenchido quando vazio e nunca há perda. Não cobre nenhuma quebra: use em uma atualização aditiva que divide um campo. As chaves de when são campos do tipo; em um enum cada valor é uma option.',
          },
        ],
      },
      {
        kind: 'p',
        text: 'Um exemplo de especialização v12 com os três passos de papel (as anotações só mudam o vínculo, parentRole, nunca o filho):',
      },
      { kind: 'code', code: inPtBR(ROLES_MIGRATION_EXCERPT) },
      {
        kind: 'p',
        text: 'Ao atualizar, a app executa os passos da cadeia sobre as anotações do projeto e mostra antes o impacto: os passos com suas contagens, as perdas em destaque (valores, anotações ou vínculos apagados, com o papel limpo contando como valor) e as pendências que abrem em Incompletas. Uma quebra sem passo recusa a atualização, e Desfazer devolve a biblioteca e os dados juntos.',
      },
    ],
  },
  {
    id: 'librarycheck',
    title: 'Validação da biblioteca',
    blocks: [
      {
        kind: 'p',
        text: 'Um pacote é validado em três níveis, na ordem. Erro impede usar; aviso deixa usar.',
      },
      {
        kind: 'list',
        items: [
          'Nível 1, cada arquivo isolado e estrito: a especialização, cada componente citado e cada documento. Arquivo citado e ausente é erro; arquivo do pacote que ninguém cita é aviso.',
          'Nível 2, coerência entre arquivos: o slot declarado existe no componente, os campos que o desenho usa existem no tipo (erro), os arquivos dos exemplos existem, o scrim é um tipo, a fonte tem arquivo (aviso) e, com a versão anterior, o contrato de versão.',
          'Nível 3, prova de desenho: cada componente é desenhado com o preview e com cada exemplo, no tamanho inicial e no mínimo, e cada exemplo de sistema externo passa pela declaração. Os avisos do motor levam (aproximado), porque fora do navegador o texto é medido de forma aproximada.',
        ],
      },
      {
        kind: 'terms',
        items: [
          {
            term: 'error',
            text: 'Impede usar o pacote (arquivo ausente ou inválido, campo inexistente no desenho, quebra de versão sem passo).',
          },
          {
            term: 'warning',
            text: 'Deixa usar: fonte ausente, arquivo sem uso, campo que o desenho não usa (a menos que seja codeOnly) e campo codeOnly que o desenho usa, conteúdo maior que a caixa, nome de inherit que nenhum frame ou nó component da biblioteca oferece.',
          },
        ],
      },
      { kind: 'code', code: inPtBR(ISSUE_EXCERPT) },
      {
        kind: 'p',
        text: 'A biblioteca material3-compose do repositório passa com zero erros e zero avisos. O app, o servidor MCP (validate_library) e a skill chamam a mesma validação.',
      },
    ],
  },
  {
    id: 'validation',
    title: 'Regras de validação',
    blocks: [
      {
        kind: 'p',
        text: 'Ao aplicar, as mensagens de erro trazem o caminho, ex: layers[1].annotationTypes[0].fields[2].type: "numero" inválido; use "number".',
      },
      {
        kind: 'list',
        items: [
          'format, formatVersion (1 a 48), id, name e version obrigatórios; version inteiro ≥ 1;',
          'person e mentions exigem formatVersion 39 (abaixo dela, only allowed with formatVersion 39, na chave); person é só de primeiro nível e não aceita default, suggestions, completion, linkedRef, mentions nem tags; multiple só em person; mentions só em campo string de primeiro nível; um campo mentions cuja regra de completion casa @ recebe o aviso mentions-completion;',
          'ids de camada únicos; ids de tipo únicos na especialização inteira; key única no tipo e nas colunas; nenhuma key começando com _;',
          'allowedChildren só referencia tipos existentes, em outra camada (a partir da formatVersion 13, também na camada do próprio dono);',
          'todo tipo com requiresOwner: true aparece no allowedChildren de algum tipo (na formatVersion 11, no conjunto resolvido dos filhos de algum dono: por id, por camada inteira ou por grupo);',
          'default compatível com o tipo (e presente em options no enum); ref sem default;',
          'columns só com tipos simples ou, na formatVersion 7, ref (com accepts; a partir da formatVersion 34 uma coluna pode ser table, até 4 níveis); rowLabel obrigatório em table com tags e apontando para uma coluna string;',
          'formatVersion 35, object: só na versão 35 (antes dela o erro é só é permitido com formatVersion 35, no seu type); fields obrigatório e não vazio, chaves únicas por objeto; required, default, options, accepts, tags e rowLabel recusados no objeto; group, codeOnly e appearance recusados em um campo interno (only valid on a top-level field); um visibleWhen interno cita só irmãos enum, string ou number do mesmo objeto, nunca o próprio campo; required com visibleWhen interno é válido; objetos e tabelas aninham no máximo 4 níveis juntos (a field nests at most 4 levels of tables and objects, no type do quinto);',
          'labelField aponta para um campo string do tipo;',
          'accepts com pelo menos uma etiqueta, free: true ou annotations; etiquetas no formato [a-z0-9-]+;',
          'formatVersion 14, accepts.annotations: só na versão 14 (antes dela o erro é só é permitido com formatVersion 14, no caminho …accepts.annotations do campo ou da coluna); lista não vazia de ids de tipo ou cláusulas { layer, groups } da mesma especialização; erros iguais aos de allowedChildren: camada, grupo ou tipo inexistente;',
          'formatVersion 15, tokens: só na versão 15 (antes dela o erro é só é permitido com formatVersion 15, no caminho tokens); modes lista não vazia de nomes distintos [a-z0-9][a-z0-9-]*; nome de token no mesmo padrão; cada valor é texto ou número, simples ou com todos os modos (e só eles) do mesmo tipo;',
          'formatVersion 15, icons: só na versão 15 (no caminho icons); caminho relativo do pacote, terminando em .json, sem ., .. nem unidade; o arquivo apontado é conferido pela validação da biblioteca;',
          'formatVersion 15, structural: só na versão 15 (no caminho …annotationTypes[n].structural); booleano; true com component no mesmo tipo é erro;',
          'formatVersion 15, origins[].kind: só na versão 15 (no caminho origins[n].kind); tree (padrão) ou measured; a measured aceita só system, kind, name e booleans (node, screen e examples são erro, com o caminho);',
          'formatVersion 16, calls e formats, e um path ou positional em params: só na versão 16 (antes dela o erro é só é permitido com formatVersion 16, no caminho de cada um); o template de formats deve conter {value}; um path em params deve ter o primeiro segmento em calls ("<name>" não está em calls). signature, ignore e fieldModels são aceitos da 16 à 44 e nunca lidos; a partir da 45 cada um é o erro só é permitido até formatVersion 44. formatVersion 45, null em params ou slots de um caso de variants: só na versão 45 (antes dela o erro é só é permitido com formatVersion 45) e só para uma chave que a base declara (null só remove uma chave que a base declara).',
          'formatVersion 17, slots no tipo e no code: só na versão 17 (antes dela o erro é só é permitido com formatVersion 17, no caminho de cada um); o id de um slot segue [a-z][a-zA-Z0-9_-]* e é único no tipo; accepts usa a sintaxe de allowedChildren (tipos, camadas e grupos que existem) e não pode ser vazio; max é um inteiro ≥ 1; o validador do pacote exige que cada slot do tipo e cada chave de code.slots seja um slot do componente (slot não existe no componente), e um parâmetro de code.slots que a ficha citada não tem com role slot é só aviso.',
          'formatVersion 18, accessibility na raiz e no tipo: só na versão 18 (antes dela o erro é só é permitido com formatVersion 18, no caminho de cada chave); role é um dos papéis listados; touchTarget tem width e height maiores que 0 e mode visual ou expanded, e no tipo exige um role interativo; label.fields são campos string ou enum do tipo; o id de uma parte é único e o when dela é um campo, uma tabela ou tabela.coluna que existe; uma parte não tem touchTarget.',
          'platforms: id no formato [a-z0-9-]+, único, e name obrigatório; platforms e code a partir da formatVersion 2; sources (origens externas) a partir da formatVersion 3;',
          'formatVersion 11, filhos por camada e grupo: só na versão 11 (antes dela o erro é só é permitido com formatVersion 11, no caminho exato); cada item de allowedChildren é um id de tipo ou uma cláusula { layer, groups } estrita (outra propriedade é erro, e groups vazio também); erros: layer que não é camada da especialização ou é a do próprio dono antes da formatVersion 13 (filhos devem estar em outra camada) e grupo inexistente na camada da cláusula; requiresOwner conferido no conjunto resolvido; groups da camada com id não vazio e único na camada e name não vazio; groups do tipo não vazio, sem repetição e só da própria camada; avisos: 20 ids ou mais em texto no mesmo allowedChildren e grupo que nenhum tipo usa;',
          'formatVersion 23, valores com nome em tokens: axes, aliases, compostos, valores por eixo e o envoltório $value só na versão 23 (antes dela tokens.axes é only allowed with formatVersion 23 e modes continua obrigatório); modes e axes juntos são use modes or axes, not both; as regras de eixo, alias, composto e envoltório e as mensagens estão em "Tokens de design";',
          'formatVersion 23, { "$tokens": "<grupo>" } em suggestions: só na versão 23 (antes dela o erro é only allowed with formatVersion 23, no caminho do item); só em campo ou coluna string; no token in group "x" e the token "<name>" of group "x" is not fixed text; a lista que resulta da expansão segue as regras de suggestions (até 200);',
          'formatVersion 36 e 40, arrows no tipo: em um tipo de marcação a partir da versão 36 e em um tipo que se aplica a setas a partir da 40 (antes dela o erro é só é permitido com formatVersion 36 ou 40, no caminho de arrows, mesmo para um objeto vazio); um objeto com ao menos uma chave e só line, start, end, color e variants (qualquer outra chave é unknown key, na chave); line é solid ou dashed e start e end são none, arrow, open-arrow, hollow-triangle, diamond, hollow-diamond ou dot, cada erro no próprio caminho; abaixo da 40, start, color, variants e os marcadores além de arrow, dot e none são só é permitido com formatVersion 40, no próprio caminho; color é #RRGGBB ou um { "$token" } de um token de cor; variants.field é um campo enum de primeiro nível do tipo, cada caso é uma opção dele com ao menos um de line, start, end e color, e há ao menos um caso;',
          'formatVersion 25, decorative no tipo: só na versão 25 (antes dela o erro é só é permitido com formatVersion 25, no caminho do tipo); um booleano; true junto com floating: true, com structural: true ou em um tipo só de seta é erro, no caminho de decorative;',
          'formatVersion 26, except na cláusula do accepts de um slot: só na versão 26 (antes dela o erro é só é permitido com formatVersion 26, no caminho except da cláusula); uma lista não vazia de ids de tipo sem repetição, cada um um tipo que a cláusula cobre (a camada dela e, com groups, um dos seus grupos), senão o tipo "<id>" não é coberto por esta cláusula, em except[e]; allowedChildren e accepts.annotations continuam recusando except como propriedade desconhecida;',
          'formatVersion 26, fieldGroups, group e visibleWhen: só na versão 26 (antes dela o erro é só é permitido com formatVersion 26, no caminho da chave); group e visibleWhen só em um campo do tipo (em coluna de table o erro é só é válido em um campo, não em uma coluna de table); o id de fieldGroups é [a-z0-9-]+ e único, um grupo que nenhum campo cita é o grupo de campos "<id>" não tem campo, e um grupo não declarado é o grupo de campos "<id>" não está declarado em fieldGroups; visibleWhen é um objeto não vazio cujas chaves são campos enum, string ou number do tipo (o campo "<key>" não existe no tipo, ou visibleWhen só cita campos enum, string ou number), nunca o próprio campo e, em um grupo, nunca um campo desse grupo; required: true em um campo com visibleWhen ou em um grupo com visibleWhen é um campo obrigatório não pode ficar oculto: tire required ou visibleWhen;',
          'formatVersion 41, placeholder, swatches, $any e $style: só na versão 41 (antes dela o erro é só é permitido com formatVersion 41, no caminho da chave); placeholder só em campo string do tipo e não vazio (spec.topLevelOnly em coluna ou campo interno, spec.onlyStringField em outro tipo); swatches só em campo ou coluna color (spec.swatchesOnlyColor), de 1 a 24 itens (spec.swatchesCount), cada um #RRGGBB (spec.notAColor) e nenhum repetido sem diferenciar maiúsculas (spec.swatchesRepeated); $any uma lista não vazia de condições (spec.visibleWhenAnyList), nenhuma contendo outro $any (spec.visibleWhenAnyNested); $style um booleano (spec.visibleWhenStyleBoolean); nem $any nem $style no visibleWhen de um campo interno de um object (spec.visibleWhenInnerKey); um passo map-values para um campo que virou color precisa de destino #RRGGBB;',
          'formatVersion 48, suggestions em campo, coluna ou campo interno number: só na versão 48 (antes dela o erro é only allowed with formatVersion 48, em suggestions); de 1 a 200 números finitos e distintos, e outro item (suggestions of a number field are finite numbers) ou uma repetição é erro no item;',
          'formatVersion 28, completion: só na versão 28 (antes dela o erro é only allowed with formatVersion 28, em completion) e só em campo ou coluna string; rules uma lista de 1 a 32 regras (cannot be empty, at most 32 rules), uma regra só com after, items, itemsBy e insert; after de 1 a 200 caracteres (at most 200 characters) no subconjunto aceito (not supported in a completion pattern: backreference, lookahead, lookbehind ou outra construção; invalid pattern: <motivo>; repeat count above 100) com um grupo de captura (a rule needs a capture group for the typed text); items uma lista sob as regras de suggestions ou um mapa de listas (an items map needs itemsBy; itemsBy needs an items map; "<nome>" is not a named group of after); insert com $item, $0 no máximo uma vez e $$ (unknown placeholder: $<x>, $0 more than once, insert cannot have a line break).',
          'formatVersion 29, design e topics: só na versão 29 (antes dela o erro é só é permitido com formatVersion 29, em design e em documents[n].topics); design é um objeto estrito com ao menos uma de spacing, typography, actions e rules, e cada objeto dentro dele é estrito; spacing.scale é { "$tokens": "<grupo>" } de um grupo de tokens numéricos ou uma lista de ao menos 2 números acima de 0 ou { "$token": "<nome>" }; spacing.screenMargin é um número a partir de 0, um { "$token" } ou { by, values } com by um conjunto de classes da especialização e um valor para qualquer uma das suas classes (uma classe omitida usa o padrão por largura); typography.roles é { "$tokens": "<grupo>" } ou uma lista de nomes de token, cada um composto com um size numérico ou um token numérico; actions.primary é uma lista de { type, where? } com um tipo da especialização e where citando campos enum do tipo e suas opções; rules é uma lista de regras próprias { id, topic, text, severity?, why? } (id lib.<nome> e único, topic um de spacing, alignment, hierarchy, typography, color, layout, components, forms, states, navigation, content e accessibility, text de 1 a 500 caracteres, severity must ou should) e de alterações { overrides, reason, off?, params?, check? } (overrides o id de uma regra genérica, uma vez; reason de 1 a 500 caracteres, obrigatório; ao menos um de off, params e check; off true exclui os outros dois; params números a partir de 0; check só false), e uma biblioteca pode mudar ou desligar qualquer regra, as must inclusive, com o seu motivo; topics em um documento é uma lista de ao menos um id de tópico distinto dos doze acima. Dois avisos, em um arquivo válido: design-unknown-rule (um overrides que nenhuma regra do catálogo do guia de design tem) e design-unknown-param (um nome em params que a regra não tem); o catálogo cresce com a versão do MCP e a orientação ignora uma entrada que tenha um dos dois.',
          'formatVersion 38, notes em um tipo: só na versão 38 (antes dela o erro é só é permitido com formatVersion 38, em <tipo>.notes); texto que é o caminho de um .md do pacote, com as regras de um doc em texto (must be text para um objeto; caminho inválido ou extensão errada como no doc); o id notes de catalogPage.sections e catalogPage.notesTitle também são só da versão 38, no próprio caminho; notesTitle é texto (must be text) de 1 a 40 caracteres depois de aparar (cannot be empty, at most 40 characters). Nenhum aviso em caso algum.',
          'formatVersion 40, inlineFormats: só na versão 40 (antes dela o erro é só é permitido com formatVersion 40, em inlineFormats); uma lista que não é vazia (deve ser uma lista de formatos de texto inline, não pode ser uma lista vazia) de objetos só com id, name, delimiters, entities e tags (chave desconhecida: <chave>, na chave); id com letras minúsculas, dígitos e hífens e único (formato inline "<id>" repetido); name texto não vazio; delimiters dois caracteres únicos e distintos; entities true ou false; tags um objeto não vazio de nomes de tag em minúsculas, cada um um objeto só com style, before, after, hide e icon (hide só true; icon sozinho: icon vai sozinho em uma tag; $index, $lines, $var, $provided, $style.name, $container.* e $anchor.* são não disponível em um formato inline: <nome>);',
          'formatVersion 33, catalogPage: só na versão 33 (antes dela o erro é só é permitido com formatVersion 33, em catalogPage); um objeto que não é vazio (must be an object, cannot be empty), sem chave além de sections, header e notesTitle (notesTitle a partir da formatVersion 38) (unknown property); sections uma lista (must be a list of section ids) que não é vazia (cannot be empty; remove the key or list at least one item); header uma lista (must be a list of header parts; [] é válido); cada item um texto (must be text), um dos ids (section "<id>" is invalid; use doc, notes, props, code, sources, gallery or playground, com notes só a partir da formatVersion 38; header part "<p>" is invalid; use id, description or notices) e sem repetição (section "<id>" repeated, header part "<p>" repeated, na repetição). Nenhum aviso em nenhum caso.',
          'formatVersion 32, patterns: só na versão 32 (antes dela o erro é só é permitido com formatVersion 32, em patterns); uma lista de 1 a 50 entradas (cannot be empty, at most 50 patterns), cada uma um objeto estrito; id obrigatório, [a-z0-9-]+ e único; name obrigatório; description, when e whenNot texto que não é vazio, when e whenNot de até 400 caracteres; aliases de 1 a 16 textos de 1 a 48 caracteres, distintos depois de aparar e ignorando maiúsculas e acentos; file obrigatório, um caminho .json do pacote que nenhuma outra entrada cita (file "<caminho>" is already the file of the pattern "<id>"); doc um caminho .md do pacote; appliesIn como em um tipo, sem a regra sobre onde um tipo se aplica. No nível 1 da biblioteca cada file e doc precisa existir (file not found: <caminho>) e um doc vazio é um aviso (empty document). Uma biblioteca sem patterns nunca é erro nem aviso.',
          'formatVersion 31, color, icon, appearance e styles: só na versão 31 (antes dela o erro é só é permitido com formatVersion 31, no caminho do tipo do campo ou da coluna, de appearance ou de styles); o default de color é #RRGGBB e o de icon é um nome da biblioteca ([a-z0-9][a-z0-9-_]*, nunca <pacote>:<nome>); appearance é true ou false, só em um campo do primeiro nível que não seja ref (erro em um campo ref e em uma coluna de table); styles é uma lista não vazia de objetos estritos com name (não vazio, único no tipo ignorando maiúsculas), description opcional e values só com campos do tipo, nunca um campo ref, cada um válido para o seu campo e sem _id em uma linha de table.',
          'formatVersion 30, usage no tipo: só na versão 30 (antes dela o erro é só é permitido com formatVersion 30, em usage); um objeto estrito com ao menos um de when, whenNot, aliases, emphasis e related; when e whenNot de 1 a 400 caracteres; aliases uma lista de 1 a 16 textos de 1 a 48 caracteres, distintos depois de aparar e ignorando maiúsculas e acentos; emphasis um nível ou { field, high?, medium?, low? } com field um campo enum do primeiro nível do tipo, ao menos um nível, cada opção do campo, em um lugar só; related uma lista de 1 a 12 ids distintos de tipos da especialização, nunca o próprio tipo. Um tipo sem usage nunca é erro nem aviso.',
          'formatVersion 27, touchTarget.spacing na raiz e no tipo: só na versão 27 (antes dela o erro é só é permitido com formatVersion 27, no caminho touchTarget.spacing, mesmo com false); um valor que não é true nem false é deve ser true ou false; true com mode "expanded" é spacing: só é válido com mode "visual"; true com width diferente de height é spacing: exige width igual a height.',
          'formatVersion 24, codeOnly em um campo: só na versão 24 (antes dela o erro é só é permitido com formatVersion 24); um booleano; em coluna de table o erro é só é válido em um campo, não em uma coluna de table;',
          'formatVersion 24, passo add-field em migrations: só na versão 24 (antes dela o erro é só é permitido com formatVersion 24, em migrations[i].steps[j].op); chaves estritas type e field; type é tipo desta versão e field é campo ou table.coluna dele; cada versão é conferida com os seus próprios campos (reconstruídos a partir do arquivo desfazendo as migrações seguintes), então um remove-field de um campo que um add-field posterior traz de volta é válido; um remove-field de X seguido de add-field de X na mesma migração é válido; aviso: um add-field de um campo que a versão anterior já tinha (library.fieldAlreadyInVersion);',
          'formatVersion 22, sources simples: origins na raiz e system com file num exemplo do tipo são recusados (só é permitido até a formatVersion 21, na chave); path numa origem de campo ou coluna vale para qualquer system, com sintaxe válida e sem [*]; slot e ignore numa origem de tipo valem para qualquer system (o slot ainda exige o slot do componente no nível do pacote, o ignore não tem repetição); uma origem de campo ou coluna precisa de name ou path; nenhum system é executável;',
          'formatVersion 21, containerClasses, classes num tamanho pronto e appliesIn no tipo: só na versão 21 (antes dela o erro é só é permitido com formatVersion 21, no caminho de cada chave); um conjunto tem id único em [a-z0-9-]+ que nunca é width nem height, name não vazio e uma lista não vazia de classes com ids únicos no conjunto; by é "width" ou "height"; num conjunto calculado (com by) toda classe, menos a última, tem below, um número maior que 0 que cresce ao longo da lista (o erro fica na classe: below é obrigatório em todas as classes, menos na última; a última classe não tem below; below deve crescer ao longo da lista), e num conjunto escolhido below é erro; classes num tamanho pronto cita um conjunto escolhido da especialização e uma de suas classes; appliesIn é um objeto não vazio cujas chaves são conjuntos da especialização e cujos valores são listas não vazias, sem repetição, de classes desse conjunto (em appliesIn.<set>), e só num tipo que se aplica a marcações e não é flutuante; formatVersion 21, documents: só na versão 21 (antes dela o erro é só é permitido com formatVersion 21, no caminho documents); uma lista não vazia de { id, name, doc } estritos, id em [a-z0-9-]+ e único, name não vazio, doc um .md do pacote ou { repo, path } com repo declarado em docRepos (um doc em texto é arquivo citado do pacote; um { repo, path } conta como uso do seu repositório); formatVersion 21, accessibility.variants: só na versão 21 (antes dela o erro é só é permitido com formatVersion 21, em accessibility.variants); field é um campo enum do tipo (não é campo do tipo, deve ser campo enum do tipo); cases tem ao menos um caso (declare at least one case) e cada chave é uma opção do campo; um caso declara role, label ou os dois (caso vazio: declare role ou label); role está na lista; os campos do label são campos string ou enum do tipo; qualquer outra chave, touchTarget e parts inclusos, é unknown key; o aviso label-without-role também vale para um caso cujo papel resolvido é ausente ou none e que declara label;',
          'formatVersion 20, fileFormats: só na versão 20 (antes dela o erro é só é permitido com formatVersion 20, em fileFormats); uma lista de objetos estritos (outra chave é unknown key: <key>, no caminho exato dela); id é [a-z0-9][a-z0-9-]* e único, name não é vazio, extension é [a-z0-9]+, plugin é um caminho do pacote que termina em .js, contract é obrigatório e só 1, scope é project, container ou marking (marking só a partir da formatVersion 37, senão só é permitido com formatVersion 37, em fileFormats[i].scope; outro valor é invalid scope); cada exemplo tem name não vazio, único no formato, um file que é caminho do pacote e um input opcional que é caminho .json do pacote; o nível 1 do validador da biblioteca confere que o plugin, os arquivos dos exemplos e o input existem no pacote e que o plugin tem no máximo 1 MiB (erro em fileFormats[i].plugin); nada aqui executa um plugin;',
          'formatVersion 19, passo copy-field em migrations: só na versão 19 (antes dela o erro é só é permitido com formatVersion 19, em migrations[i].steps[j].op); chaves estritas type, from, to e when; type é tipo desta versão e to é campo ou coluna dele; from pode não existir; from e to são ambos campos ou ambos colunas da mesma tabela, nunca um campo table e nunca o mesmo; when não é vazio, suas chaves são campos de primeiro nível do tipo que não são table nem ref, cada valor é texto, número ou lista não vazia deles e em um enum cada valor é uma option; aviso: um from que não era campo do tipo na versão anterior;',
          'formatVersion 12, passos de papel em migrations: rename-role, remove-role e set-role só na versão 12 (de 4 a 11 o erro é só é permitido com formatVersion 12, no caminho migrations[i].steps[j].op); chaves estritas; rename-role: type é tipo desta versão com childRoles, to é papel dele e from não é; remove-role: type é tipo desta versão, role não é papel dele e mode é clear ou unlink; set-role: type tem childRoles, role é papel dele e childType só confere o formato de id; aviso: rename-role.from ou remove-role.role que não era papel do tipo na versão anterior;',
          'formatVersion 11, childRoles e childRolesLabel: só na versão 11; childRoles não vazia, de { id, name, description? } estritos, com id não vazio e único no tipo e name não vazio; só em tipo com allowedChildren; childRolesLabel texto não vazio e só com childRoles; sem ele a app usa "Papel";',
          'formatVersion 11, docRepos e doc objeto: só na versão 11; docRepos[n] com as regras do repo de plataforma (url obrigatória http(s):// sem espaços, urlTemplate opcional com {path}, ref opcional não vazio) e id no formato [a-z0-9-]+ e único; doc objeto { repo, path } estrito: repo precisa estar em docRepos, path relativo (sem ., .. nem / no começo), terminando em .md e sem #; o doc em texto continua valendo da versão 4 em diante; aviso: repositório de docRepos que nenhum doc usa;',
          'formatVersion 10, notices: só na versão 10 (antes dela o erro é só é permitido com formatVersion 10, no caminho do tipo, do campo ou da coluna); lista de objetos estritos com kind (pending, deprecated, diverges ou removed) e message (não vazia nem só espaços) obrigatórios, since (data real AAAA-MM-DD) e ref (texto não vazio) opcionais; dois avisos com o mesmo kind e a mesma message são o erro aviso repetido, no caminho do segundo; qualquer outra propriedade é recusada;',
          'formatVersion 7, floating, appliesTo e coluna ref: só na versão 7 (antes dela o erro é só é permitido com formatVersion 7); floating booleano; appliesTo não vazio, sem repetição, só com "marking" e "arrow", e sem component nem floating num tipo só de seta;',
          'formatVersion 23, token em background: containers[n].background (e, numa origem, screen.background, como valor inteiro, como entrada de values e como default) pode ser { "$token": "nome" } a partir da versão 23 (containers) ou 15 (as origens vão até a 21); antes dela o erro é só é permitido com formatVersion 23 (15 numa origem); o nome é de um token da mesma especialização com valor de cor, senão o erro o token "x" não existe nos tokens da especialização ou o token "x" é número, mas aqui se espera cor, no caminho do fundo; qualquer outra chave junto de $token é recusada;',
          'formatVersion 6, containers: só na versão 6 (antes dela o erro é só é permitido com formatVersion 6); id no formato [a-z0-9-]+ e único na lista; name não vazio; width e height inteiros de 1 a 20000; background opcional, #RRGGBB (ou um token de cor a partir da versão 23, próximo item); qualquer outra propriedade é recusada;',
          'formatVersion 5, repo: só na versão 5, dentro de uma entrada de platforms (antes dela o erro é só é permitido com formatVersion 5); url obrigatória, começando com http:// ou https://; urlTemplate opcional, http(s):// e com {path}; ref opcional, texto não vazio; qualquer outra propriedade é recusada. Plataforma com path em algum tipo e sem repo é só aviso (path-without-repo);',
          'code só em especializações com platforms; os ids de code precisam existir em platforms;',
          'chaves de params e values precisam ser campos do tipo; values só para enum (chaves que existam em options) e, a partir do formatVersion 42, para icon (chaves que sejam nomes de ícone); symbol obrigatório e path, se houver, relativo à raiz do repo da plataforma;',
          'formatVersion 4: fonts, origins, migrations, component, doc e examples só a partir da versão 4, com caminhos do pacote relativos e a extensão certa; fonts sem par family + weight + style repetido; examples com name único e um só modo; path só em sistema declarado em origins (e obrigatório nele), slot e ignore só nele (ignore também junto de signature, formatVersion 16); migrations com from e to coerentes e passos que citam tipos e campos que existem;',
          'color no formato #RRGGBB; propriedades desconhecidas são rejeitadas.',
        ],
      },
    ],
  },
  {
    id: 'example',
    title: 'Exemplo comentado: SDUI',
    blocks: [
      { kind: 'code', code: inPtBR(SDUI_EXCERPT) },
      {
        kind: 'list',
        items: [
          'Duas camadas: Componentes e Eventos, cada uma com seus tipos.',
          'Button: id é obrigatório (sem ele a anotação fica incompleta) e estilo já vem como primary (default).',
          'Button lista onClick em allowedChildren, e onClick tem requiresOwner: um onClick só existe ligado a um Button.',
          'Input.dado é um ref: aceita atributos com a etiqueta data-field (ex: as linhas de atributos da Classe, do Modelo de dados) e também tuplas de anotações livres.',
          'platforms declara os dois alvos de código em que o agente escreve a solução, o android e o bff, cada um com o repo da sua biblioteca (url, o urlTemplate do link de um arquivo e a ref a que o code corresponde).',
          'code diz como se cria uma instância de cada tipo: no android, o symbol é o composable a chamar (com.app.ds.DSButton) e o path é o arquivo que o define, relativo à raiz do repo; no bff, o symbol é a função Kotlin que gera o nó JSON (com.app.bff.sdui.button), e não o nome do nó. O agente lê o arquivo para ver a assinatura e escreve a chamada.',
          'params diz com que nome o campo é passado (estilo vai em style no Android e em variant no BFF) e values como o valor do enum é escrito no código (primary vira ButtonStyle.Primary); notes orienta (a função do BFF devolve o nó do componente no JSON da tela).',
          'O exemplo completo (com table, number, labelField e outros) pode ser baixado abaixo.',
        ],
      },
    ],
  },
];

// portuguese-guard:end

const content: Record<Locale, readonly HelpSection[]> = { 'pt-BR': ptBR, 'en-US': enUS };

export function specHelpSections(locale: Locale): readonly HelpSection[] {
  return content[locale];
}
